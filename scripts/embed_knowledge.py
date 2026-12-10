"""Turn prepared passages into local Nomic vectors."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KNOWLEDGE = ROOT / "knowledge"
MODEL = "nomic-embed-text-v1.5"

DOMAINS = {
    "programs": {
        "passages": "passages/programs/programs.jsonl",
        "embeddings": "embeddings/programs/embeddings.jsonl",
    },
    "courses": {
        "passages": "passages/courses/courses.jsonl",
        "embeddings": "embeddings/courses/embeddings.jsonl",
    },
    "general-curriculum": {
        "passages": ["passages/general-curriculum/checksheet.jsonl",
                     "passages/general-curriculum/degree-requirements.jsonl",
                     "passages/general-curriculum/advising.jsonl"],
        "embeddings": "embeddings/general-curriculum/embeddings.jsonl",
    },
    "concepts": {
        "passages": "passages/concepts/concepts.jsonl",
        "embeddings": "embeddings/concepts/embeddings.jsonl",
    },
}


def load_jsonl(path):
    records = []
    with path.open(encoding="utf-8") as file:
        for line in file:
            if line.strip():
                records.append(json.loads(line))
    return records


def passages(knowledge=KNOWLEDGE, domain="programs"):
    """Child chunks from one domain's passage export only."""
    try:
        relative = DOMAINS[domain]["passages"]
    except KeyError:
        known = ", ".join(sorted(DOMAINS))
        raise ValueError(f"Unknown domain {domain!r}; choose one of: {known}") from None
    records = []
    for source in relative if isinstance(relative, list) else [relative]:
        path = knowledge / source
        if not path.is_file():
            raise ValueError(f"No passages to embed: missing {source}")
        records.extend(load_jsonl(path))
    if not records:
        raise ValueError("No passages to embed")
    ids = [record["id"] for record in records]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate passage ids")
    for record in records:
        if not str(record.get("text", "")).strip():
            raise ValueError(f"Empty passage: {record.get('id')}")
    return records


def embed_texts(texts, task_type, embed_text=None):
    """Passages use search_document. A question uses search_query."""
    if embed_text is None:
        from nomic import embed
        embed_text = embed.text
    result = embed_text(
        texts=list(texts),
        model=MODEL,
        task_type=task_type,
        inference_mode="local",
    )
    vectors = result["embeddings"]
    if len(vectors) != len(list(texts)):
        raise ValueError("Nomic returned a different number of vectors")
    return vectors


def embed_passages(records, embed_text=None):
    vectors = embed_texts(
        [record["text"] for record in records], "search_document", embed_text,
    )
    return [
        {"id": record["id"], "embedding": vector}
        for record, vector in zip(records, vectors)
    ]


def embed_query(question, embed_text=None):
    text = question.strip()
    if not text:
        raise ValueError("Question must not be blank")
    return embed_texts([text], "search_query", embed_text)[0]


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    domain = args[0] if args else "programs"
    if domain not in DOMAINS:
        known = ", ".join(sorted(DOMAINS))
        raise SystemExit(f"Unknown domain {domain!r}; choose one of: {known}")
    if len(args) > 1:
        raise SystemExit("Usage: python3 scripts/embed_knowledge.py [domain]")

    embedded = embed_passages(passages(domain=domain))
    out = KNOWLEDGE / DOMAINS[domain]["embeddings"]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        "".join(json.dumps(item) + "\n" for item in embedded),
        encoding="utf-8",
    )
    print(f"Embedded {len(embedded)} {domain} passages → {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
