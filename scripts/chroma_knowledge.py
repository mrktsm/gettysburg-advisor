"""Store the CS program and Gettysburg Curriculum passages in local Chroma and search them."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from chromadb.api.types import Documents, EmbeddingFunction
from chromadb.utils.embedding_functions import register_embedding_function

from scripts.embed_knowledge import KNOWLEDGE, embed_passages, embed_query, passages

CHROMA_PATH = KNOWLEDGE / "chroma"
COLLECTION = "cs-programs"

# Placeholder cutoff, not yet empirically validated -- tuning the real number
# is the architecture spine's own already-logged Deferred item ("retrieval
# top-k and nothing-relevant policy... needs experimentation, not an invented
# number"). This only fixes the structural bug that no gate existed at all.
# Chroma's cosine `distance` here is 1 - cosine_similarity, ranging 0
# (identical) to 2 (opposite), with 1 at orthogonal -- NOT the more common
# 0-1 similarity scale. A hit is dropped when its distance is above this.
DISTANCE_THRESHOLD = 1.0

# Cached collection handle, populated lazily on first real call -- but only
# for the true default call signature (path=CHROMA_PATH, client_factory=
# None), the only shape search()'s own default `collection=None` path ever
# uses in production. A call with an explicit path and/or client_factory
# (only tests do this today) always builds fresh and never reads or
# populates this cache.
_default_collection = None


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


def open_collection(path=CHROMA_PATH, client_factory=None):
    """Local collection. Cosine space, and no Chroma embedder.

    Caches the handle at module scope, but only when called with the true
    default signature (path=CHROMA_PATH, client_factory=None). An explicit
    path and/or client_factory always builds fresh and bypasses the cache --
    required so a caller supplying its own client_factory (as tests do)
    always sees it actually run.
    """
    global _default_collection
    use_cache = path == CHROMA_PATH and client_factory is None
    if use_cache and _default_collection is not None:
        return _default_collection
    if client_factory is None:
        def client_factory(folder):
            import chromadb
            return chromadb.PersistentClient(path=str(folder))
    client = client_factory(path)
    collection = client.get_or_create_collection(
        name=COLLECTION,
        metadata={"hnsw:space": "cosine"},
        embedding_function=SuppliedVectors(),
    )
    if use_cache:
        _default_collection = collection
    return collection


def _metadata(record):
    clean = {}
    for key, value in record.get("metadata", {}).items():
        if value is None:
            continue
        if isinstance(value, (str, int, float, bool)):
            clean[key] = value
    return clean


def index_passages(records, embed_text=None, collection=None):
    """Upsert the current passages, then drop ids that are no longer in the file."""
    if collection is None:
        collection = open_collection()
    embedded = {
        item["id"]: item["embedding"]
        for item in embed_passages(records, embed_text)
    }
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
    return ids


def search(question, embed_text=None, collection=None, n_results=3):
    """Embed the question with search_query and return the nearest passages
    within the confidence-threshold cutoff. Hits beyond DISTANCE_THRESHOLD
    are dropped entirely, not flagged-but-included."""
    if collection is None:
        collection = open_collection()
    stored = collection.get(include=[])["ids"]
    if not stored:
        return []
    vector = embed_query(question, embed_text)
    found = collection.query(
        query_embeddings=[vector],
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
        if distance > DISTANCE_THRESHOLD:
            continue
        hits.append({
            "id": item_id,
            "text": document,
            "distance": distance,
            "metadata": metadata or {},
        })
    return hits


def print_hits(hits):
    if not hits:
        print("No passages matched")
        return
    for hit in hits:
        metadata = hit["metadata"] or {}
        print(f"{hit['id']}  distance {hit['distance']:.4f}")
        title = metadata.get("title")
        if title:
            print(title)
        basis = metadata.get("applicability_basis")
        if basis:
            print(basis)
        print()


def main(argv=None):
    args = sys.argv[1:] if argv is None else list(argv)
    if args:
        print_hits(search(" ".join(args)))
        return
    indexed = index_passages(passages())
    print(f"Indexed {len(indexed)} passages")


if __name__ == "__main__":
    main()
