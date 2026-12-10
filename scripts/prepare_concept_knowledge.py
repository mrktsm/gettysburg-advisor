"""Turn matched Wikipedia concepts into passages for embedding; no model or network access.

Step 3 of the concept-knowledge pipeline (extract -> Wikipedia -> passages -> embed -> index).
Reads knowledge/sources/concepts/wikipedia-concepts.json (from fetch_wikipedia_concepts.py) and
writes knowledge/passages/concepts/concepts.jsonl, one passage per matched concept. Unresolved
concepts get no passage.

  .venv/bin/python scripts/prepare_concept_knowledge.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.knowledge_records import OUTPUT, record, validate

SOURCE = ROOT / "knowledge/sources/concepts/wikipedia-concepts.json"
PASSAGES = OUTPUT / "passages/concepts/concepts.jsonl"


def concept_passages(source=SOURCE):
    data = json.loads(Path(source).read_text())
    reference = str(Path(source).resolve().relative_to(ROOT))
    records = []
    for concept in data["concepts"]:
        if concept["status"] != "matched":
            continue
        field = f" ({concept['context']})" if concept["context"] else ""
        text = (f"{concept['term'].capitalize()}{field}\n"
                f"Source: Wikipedia, \"{concept['wikipedia_title']}\"\n\n{concept['extract']}")
        records.append(record(
            f"concept:{concept['id']}", text,
            document_type="concept", source_id="wikipedia", source_reference=reference,
            title=concept["term"], section="Wikipedia lead", section_order=1,
            concept=concept["term"], field=concept["context"],
            courses=", ".join(c["code"] for c in concept["courses"]),
            wikipedia_title=concept["wikipedia_title"], wikipedia_url=concept["wikipedia_url"],
            wikipedia_revision=concept["wikipedia_revision"], license=concept["license"],
        ))
    return records


def main():
    records = concept_passages()
    validate(records)
    PASSAGES.parent.mkdir(parents=True, exist_ok=True)
    PASSAGES.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
    print(f"Wrote {len(records)} concept passages → {PASSAGES.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
