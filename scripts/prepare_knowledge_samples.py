"""Prepare eight knowledge samples from existing local sources."""
import hashlib
import json
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "knowledge"
DB_REFERENCE = "database/course_advising.db"
PROGRAM_REFERENCE = "data/programs/computer-science-ba-cs.json"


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


def prepare():
    records = []
    uri = (ROOT / DB_REFERENCE).resolve().as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as connection:
        connection.row_factory = sqlite3.Row
        for code in ("CS 216", "CS 301"):
            rows = connection.execute(
                "SELECT course_id, code, subject, title, description FROM courses "
                "WHERE code = ? ORDER BY course_id", (code,)
            ).fetchall()
            if len(rows) != 1 or not (rows[0]["description"] or "").strip():
                raise ValueError(f"Expected one nonempty sample description for {code}")
            row = dict(rows[0])
            records.append(record(
                f"course:{row['course_id']}:{code.replace(' ', '-')}:description",
                f"{code}: {row['title']}\nSection: Course description\n\n{row['description']}",
                document_type="course_description", source_id="sqlite-course-catalog",
                source_reference=DB_REFERENCE, title=f"{code}: {row['title']}",
                section="Course description", section_order=1,
                course_id=row["course_id"], code=code, subject=row["subject"],
            ))

    program = json.loads((ROOT / PROGRAM_REFERENCE).read_text(encoding="utf-8"))
    catalog = program["catalog"]
    text = catalog["text"]
    markers = [
        "Requirements for the Computer Science major\n",
        "The 10 courses must include:\n",
        "Plus three CS elective courses",
        "In addition to the 10 courses in computer science",
        "Bachelor of Science major in Computer Science\n",
        "Requirements for the Computer Science minor\n",
        "Grade Requirements:",
    ]
    positions = [text.index(marker) for marker in markers]
    if positions != sorted(set(positions)):
        raise ValueError("CS source headings changed; review extraction boundaries")
    introduction = text[positions[0]:positions[1]].strip()
    core = text[positions[1]:positions[2]].strip()
    electives = text[positions[2]:positions[3]].strip()
    math = text[positions[3]:positions[4]].strip()
    bs = text[positions[4]:positions[5]].strip()
    minor = text[positions[5]:positions[6]].strip()
    grades = text[positions[6]:].strip()
    sections = [
        ("computer-science-ba", "major", "BA", "Core requirements", f"{introduction}\n{core}", 1),
        ("computer-science-ba", "major", "BA", "Elective requirements", f"{introduction}\n{electives}", 2),
        ("computer-science-ba", "major", "BA", "Mathematics requirement", math, 3),
        ("computer-science-bs", "major", "BS", "Base and additional requirements",
         f"{introduction}\n{core}\n{electives}\n{math}\n{bs}", 1),
        ("computer-science-minor", "minor", "", "Minor requirements", minor, 1),
        ("computer-science", "shared", "", "Grade and enrollment restrictions", grades, 1),
    ]
    for program_id, program_type, degree, section, body, order in sections:
        if program_type != "shared":
            body += "\n\n" + grades
        metadata = dict(
            document_type="program_requirement", source_id="cs-major-minor-catalog",
            source_reference=PROGRAM_REFERENCE, source_url=catalog["url"],
            title="Computer Science major and minor", section=section,
            section_order=order, program_id=program_id, program_type=program_type,
            fetched_at=catalog["fetched_at"],
            source_requirement_term=program["requirement_term"],
        )
        if degree:
            metadata["degree"] = degree
        records.append(record(
            f"program:{program_id}:{section.lower().replace(' ', '-')}",
            f"Computer Science — {degree + ' ' if degree else ''}{program_type}\n"
            f"Section: {section}\n\n{body}", **metadata,
        ))
    validate(records)
    return records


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


def main():
    records = prepare()
    OUTPUT.mkdir(exist_ok=True)
    (OUTPUT / "samples.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")
    sources = {}
    for item in records:
        metadata = item["metadata"]
        key = metadata["source_id"]
        if key not in sources:
            sources[key] = {k: metadata[k] for k in
                ("source_id", "source_reference", "source_url", "fetched_at") if k in metadata}
            sources[key]["status"] = "needs_review"
    (OUTPUT / "sources.json").write_text(
        json.dumps(list(sources.values()), indent=2) + "\n", encoding="utf-8")
    print(f"Prepared {len(records)} sample passages")


if __name__ == "__main__":
    main()
