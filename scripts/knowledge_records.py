"""Shared helpers for prepared knowledge passages."""
import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "knowledge"


def record(identifier, text, **metadata):
    return {
        "id": identifier,
        "text": text.strip(),
        "metadata": {
            **metadata,
            "record_schema_version": "v1",
            "applicability_status": "needs_review",
            "content_hash": hashlib.sha256(text.strip().encode("utf-8")).hexdigest(),
        },
    }


def validate(records):
    required = {"document_type", "source_id", "source_reference", "title", "section",
                "section_order", "applicability_status", "content_hash", "record_schema_version"}
    if not records or len({r["id"] for r in records}) != len(records):
        raise ValueError("Expected nonempty, uniquely identified records")
    for item in records:
        metadata = item["metadata"]
        if not item["text"] or not required.issubset(metadata):
            raise ValueError(f"Incomplete passage: {item['id']}")
        if not all(isinstance(value, (str, int, float, bool)) for value in metadata.values()):
            raise ValueError("Metadata must contain only scalar values")
        if not (ROOT / metadata["source_reference"]).is_file():
            raise ValueError("Missing local source")
