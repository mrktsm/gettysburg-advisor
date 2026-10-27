"""Turn prepared passages into local Nomic vectors."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KNOWLEDGE = ROOT / "knowledge"
EMBEDDINGS = KNOWLEDGE / "embeddings.jsonl"
MODEL = "nomic-embed-text-v1.5"


def load_jsonl(path):
    records = []
    with path.open(encoding="utf-8") as file:
        for line in file:
            if line.strip():
                records.append(json.loads(line))
    return records


def _is_eligible_source(records):
    """A file is an eligible passage source only if every record in it has
    a non-empty id, text, and metadata.source_id, and metadata.applicability_status
    == "verified" -- checked by content, not by filename. This excludes
    generated artifacts that are not sources: embeddings.jsonl (this
    script's own prior output: id/embedding, no text/source_id) fails by
    construction, and samples.jsonl (an exploratory sampler unrelated to any
    committed v1 source: real id/text/source_id, but every record is still
    "needs_review", never promoted to "verified" like the two real v1
    sources) is excluded by the applicability_status condition."""
    if not records:
        return False
    for record in records:
        if not str(record.get("id", "")).strip():
            return False
        if not str(record.get("text", "")).strip():
            return False
        metadata = record.get("metadata", {})
        if not str(metadata.get("source_id", "")).strip():
            return False
        if metadata.get("applicability_status") != "verified":
            return False
    return True


def passages(knowledge=KNOWLEDGE):
    """CS BA/BS/minor and Gettysburg Curriculum checksheet passages.

    Combines knowledge/programs/*.jsonl (always included, the generated
    per-department program files) with top-level knowledge/*.jsonl sources
    (one level, non-recursive) -- the top-level files are included only
    when _is_eligible_source passes, not via a bare glob of everything
    under knowledge/, since that directory also holds generated artifacts
    and non-v1 sources (this script's own embeddings.jsonl output; the
    unrelated, still-needs_review samples.jsonl sampler).
    """
    records = []
    programs = knowledge / "programs"
    if programs.is_dir():
        for path in sorted(programs.glob("*.jsonl")):
            records.extend(load_jsonl(path))
    for path in sorted(knowledge.glob("*.jsonl")):
        file_records = load_jsonl(path)
        if _is_eligible_source(file_records):
            records.extend(file_records)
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
    EMBEDDINGS.write_text(
        "".join(json.dumps(item) + "\n" for item in embedded),
        encoding="utf-8",
    )
    print(f"Embedded {len(embedded)} passages")


if __name__ == "__main__":
    main()
