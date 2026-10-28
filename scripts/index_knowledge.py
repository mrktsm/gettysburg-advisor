"""Store prepared passages in local Chroma and search them."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from chromadb.api.types import Documents, EmbeddingFunction
from chromadb.utils.embedding_functions import register_embedding_function

from scripts.embed_knowledge import (
    DOMAINS as EMBED_DOMAINS,
    KNOWLEDGE,
    embed_passages,
    embed_query,
    load_jsonl,
    passages,
)

DOMAINS = {
    "programs": {
        "chroma": "vector-database/programs/chroma",
        "collection": "programs",
    },
    "courses": {
        "chroma": "vector-database/courses/chroma",
        "collection": "courses",
    },
    "general-curriculum": {
        "chroma": "vector-database/general-curriculum/chroma",
        "collection": "general-curriculum",
    },
}


@register_embedding_function
class SuppliedVectors(EmbeddingFunction[Documents]):
    """Chroma must not embed. Nomic vectors are passed in."""

    def __init__(self):
        pass

    def __call__(self, input):
        raise RuntimeError(
            "Pass Nomic embeddings in. This collection does not embed on its own."
        )

    @staticmethod
    def name():
        return "supplied-nomic-vectors"

    def get_config(self):
        return {}

    @staticmethod
    def build_from_config(config):
        return SuppliedVectors()

    def default_space(self):
        return "cosine"


def open_collection(path=None, client_factory=None, domain="programs"):
    """Local collection. Cosine space, and no Chroma embedder."""
    try:
        config = DOMAINS[domain]
    except KeyError:
        known = ", ".join(sorted(DOMAINS))
        raise ValueError(f"Unknown domain {domain!r}; choose one of: {known}") from None
    if path is None:
        path = KNOWLEDGE / config["chroma"]
    if client_factory is None:
        def client_factory(folder):
            import chromadb
            return chromadb.PersistentClient(path=str(folder))
    client = client_factory(path)
    return client.get_or_create_collection(
        name=config["collection"],
        metadata={"hnsw:space": "cosine"},
        embedding_function=SuppliedVectors(),
    )


def _metadata(record):
    clean = {}
    for key, value in record.get("metadata", {}).items():
        if value is None:
            continue
        if isinstance(value, (str, int, float, bool)):
            clean[key] = value
    return clean


def vectors_for_records(
    records, domain="programs", knowledge=KNOWLEDGE, embed_text=None,
):
    """Reuse embeddings.jsonl when present; otherwise embed with Nomic."""
    try:
        relative = EMBED_DOMAINS[domain]["embeddings"]
    except KeyError:
        known = ", ".join(sorted(EMBED_DOMAINS))
        raise ValueError(f"Unknown domain {domain!r}; choose one of: {known}") from None
    dump = knowledge / relative
    ids = [record["id"] for record in records]
    if not dump.is_file():
        embedded = {
            item["id"]: item["embedding"]
            for item in embed_passages(records, embed_text)
        }
        return embedded, "nomic", dump
    by_id = {item["id"]: item["embedding"] for item in load_jsonl(dump)}
    missing = [item_id for item_id in ids if item_id not in by_id]
    if missing:
        raise ValueError(
            f"Embedding dump for {domain!r} is missing {len(missing)} "
            f"passage id(s); re-run embed_knowledge for this domain "
            f"({relative})"
        )
    return {item_id: by_id[item_id] for item_id in ids}, "dump", dump


def index_passages(
    records,
    embed_text=None,
    collection=None,
    domain="programs",
    knowledge=KNOWLEDGE,
):
    """Upsert the current passages, then drop ids that are no longer in the file."""
    if collection is None:
        collection = open_collection(domain=domain)
    embedded, source, dump = vectors_for_records(
        records, domain=domain, knowledge=knowledge, embed_text=embed_text,
    )
    ids = [record["id"] for record in records]
    collection.upsert(
        ids=ids,
        documents=[record["text"] for record in records],
        embeddings=[embedded[record["id"]] for record in records],
        metadatas=[_metadata(record) for record in records],
    )
    stale = [
        item_id for item_id in collection.get(include=[])["ids"]
        if item_id not in set(ids)
    ]
    if stale:
        collection.delete(ids=stale)
    return ids, source, dump


def search(
    question=None,
    embed_text=None,
    collection=None,
    n_results=3,
    domain="programs",
    query_embedding=None,
):
    """Embed the question with search_query and return the nearest passages.

    Pass query_embedding to reuse a vector (skip a second Nomic call).
    """
    if collection is None:
        collection = open_collection(domain=domain)
    stored = collection.get(include=[])["ids"]
    if not stored:
        return []
    if query_embedding is None:
        if question is None:
            raise ValueError("Provide question or query_embedding")
        query_embedding = embed_query(question, embed_text)
    found = collection.query(
        query_embeddings=[query_embedding],
        n_results=min(n_results, len(stored)),
        include=["documents", "metadatas", "distances"],
    )
    hits = []
    for item_id, document, metadata, distance in zip(
        found["ids"][0],
        found["documents"][0],
        found["metadatas"][0],
        found["distances"][0],
    ):
        hits.append({
            "id": item_id,
            "text": document,
            "distance": distance,
            "metadata": metadata or {},
        })
    return hits


N_PER_DOMAIN = 3
MAX_RESULTS = 6
MAX_PARENT_CHARS = 6000
MAX_TOTAL_CHARS = 12000
PROGRAM_PARENTS = "passages/programs/programs-parents.jsonl"

_parents_by_knowledge = {}


def clear_program_parents_cache():
    _parents_by_knowledge.clear()


def load_program_parents(knowledge=KNOWLEDGE):
    """Map parent passage id → record. Cached per knowledge root."""
    key = str(knowledge.resolve() if hasattr(knowledge, "resolve") else knowledge)
    cached = _parents_by_knowledge.get(key)
    if cached is not None:
        return cached
    path = Path(knowledge) / PROGRAM_PARENTS
    by_id = {}
    if path.is_file():
        for record in load_jsonl(path):
            by_id[record["id"]] = record
    _parents_by_knowledge[key] = by_id
    return by_id


def expand_hits(
    hits,
    knowledge=KNOWLEDGE,
    max_results=MAX_RESULTS,
    max_parent_chars=MAX_PARENT_CHARS,
    max_total_chars=MAX_TOTAL_CHARS,
):
    """Expand program children to unique parent sections; leave other domains as-is."""
    parents = load_program_parents(knowledge)
    expanded = []
    seen = set()
    for hit in hits:
        row = dict(hit)
        meta = dict(row.get("metadata") or {})
        row["metadata"] = meta
        row["expanded_from_parent"] = False
        if row.get("domain") == "programs":
            parent_id = meta.get("parent_id")
            key = parent_id or row["id"]
            if key in seen:
                continue
            seen.add(key)
            parent = parents.get(parent_id) if parent_id else None
            if parent is not None:
                text = parent.get("text") or ""
                if len(text) > max_parent_chars:
                    text = text[:max_parent_chars]
                row["text"] = text
                row["id"] = parent_id
                parent_meta = parent.get("metadata") or {}
                for field in ("title", "degree", "program_type", "document_type"):
                    if parent_meta.get(field) is not None:
                        meta[field] = parent_meta[field]
                meta["parent_id"] = parent_id
                row["expanded_from_parent"] = True
        else:
            if row["id"] in seen:
                continue
            seen.add(row["id"])
        expanded.append(row)

    while (
        len(expanded) > 1
        and sum(len(item.get("text") or "") for item in expanded) > max_total_chars
    ):
        expanded.pop()
    return expanded[:max_results]


def search_all(
    question,
    *,
    embed_text=None,
    collections=None,
    n_per_domain=N_PER_DOMAIN,
    max_results=MAX_RESULTS,
    knowledge=KNOWLEDGE,
):
    """Embed once, search every domain, merge by distance, expand program parents."""
    text = question.strip() if isinstance(question, str) else ""
    if not text:
        raise ValueError("Question must not be blank")
    vector = embed_query(text, embed_text)
    domains = list(collections) if collections is not None else list(DOMAINS)
    combined = []
    for domain in domains:
        collection = None if collections is None else collections.get(domain)
        if collections is not None and collection is None:
            continue
        for hit in search(
            embed_text=embed_text,
            collection=collection,
            n_results=n_per_domain,
            domain=domain,
            query_embedding=vector,
        ):
            row = dict(hit)
            row["domain"] = domain
            combined.append(row)
    combined.sort(key=lambda item: item["distance"])
    hits = []
    seen = set()
    for hit in combined:
        if hit["id"] in seen:
            continue
        seen.add(hit["id"])
        hits.append(hit)
    return expand_hits(hits, knowledge=knowledge, max_results=max_results)


def print_hits(hits):
    if not hits:
        print("No passages matched")
        return
    for hit in hits:
        metadata = hit.get("metadata") or {}
        domain = hit.get("domain")
        label = f"{hit['id']}  distance {hit['distance']:.4f}"
        if domain:
            label = f"{domain}  {label}"
        print(label)
        title = metadata.get("title")
        if title:
            print(title)
        basis = metadata.get("applicability_basis")
        if basis:
            print(basis)
        print()


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    domain = None
    if args and args[0] in DOMAINS:
        domain = args[0]
        args = args[1:]
    if args:
        question = " ".join(args)
        if domain is None:
            print_hits(search_all(question))
        else:
            print_hits(search(question, domain=domain))
        return
    domain = domain or "programs"
    indexed, source, dump = index_passages(
        passages(domain=domain), domain=domain,
    )
    if source == "dump":
        print(f"Reused {len(indexed)} embeddings from {dump.relative_to(ROOT)}")
    else:
        print(f"Embedded {len(indexed)} passages with Nomic")
    print(
        f"Indexed {len(indexed)} {domain} passages → "
        f"{DOMAINS[domain]['chroma']}"
    )


if __name__ == "__main__":
    main()
