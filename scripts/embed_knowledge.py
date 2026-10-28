"""Turn prepared passages into local Nomic vectors."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KNOWLEDGE = ROOT / "knowledge"
EMBEDDINGS = KNOWLEDGE / "embeddings/programs/embeddings.jsonl"
PROGRAM_PASSAGES = "passages/programs/programs.jsonl"
MODEL = "nomic-embed-text-v1.5"


def load_jsonl(path):
    records = []
    with path.open(encoding="utf-8") as file:
        for line in file:
            if line.strip():
                records.append(json.loads(line))
    return records


def passages(knowledge=KNOWLEDGE):
    """Child chunks from the program knowledge export only."""
    path = knowledge / PROGRAM_PASSAGES
    if not path.is_file():
        raise ValueError(f"No passages to embed: missing {PROGRAM_PASSAGES}")
    records = load_jsonl(path)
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


def main():
    embedded = embed_passages(passages())
    EMBEDDINGS.parent.mkdir(parents=True, exist_ok=True)
    EMBEDDINGS.write_text(
        "".join(json.dumps(item) + "\n" for item in embedded),
        encoding="utf-8",
    )
    print(f"Embedded {len(embedded)} passages")


if __name__ == "__main__":
    main()
