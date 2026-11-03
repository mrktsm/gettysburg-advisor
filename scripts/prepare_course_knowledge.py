"""Export catalog descriptions for embedding; no model or network access."""
from collections import Counter
from contextlib import closing
import json
import re
from pathlib import Path
import sqlite3

if __package__:
    from .knowledge_records import ROOT, OUTPUT, record, validate
else:
    from knowledge_records import ROOT, OUTPUT, record, validate

DATABASE = ROOT / "database/course_advising.db"


def missing_description_passages(connection, row, reference):
    """Use explicit source labels only; never synthesize a course description."""
    code, title = row["code"], (row["title"] or "").strip()
    identifier = f"course:{row['course_id']}:{code.replace(' ', '-')}"
    metadata = dict(
        source_id="sqlite-course-catalog", source_reference=reference,
        title=f"{code}: {title}", section_order=1, course_id=row["course_id"],
        code=code, subject=row["subject"], description_status="missing",
    )
    result = []
    # Conservative screening, not a claim that excluded titles have no meaning.
    generic = re.search(r"\b(topics?|research|thesis|intern(?:ship)?|individualized|"
                        r"independent|field lab|service learning|colloquy)\b", title, re.I)
    credit = code.endswith(("-AP", "-IB")) or "placement" in title.casefold()
    if title and title.casefold() not in {"missing", "blank"} and not generic and not credit:
        result.append(record(
            identifier + ":description",
            f"{code}: {title}\nEvidence: Catalog title only.\n"
            "Course description unavailable. Title does not establish detailed content or current availability.",
            **metadata, document_type="course_description", evidence_type="title_only",
            section="Catalog title (description unavailable)",
        ))
    sections = connection.execute(
        "SELECT s.term, s.class_number, s.section, s.topic, t.term_name "
        "FROM sections s JOIN terms t ON t.term=s.term "
        "WHERE s.course_id=? AND s.course_code=? AND trim(coalesce(s.topic,''))<>'' "
        "AND s.class_status='Active' ORDER BY s.term, s.class_number",
        (row["course_id"], code),
    )
    for section in sections:
        result.append(record(
            f"{identifier}:topic:{section['term']}:{section['class_number']}",
            f"{code}: {title}\nTerm: {section['term_name']}\nSection: {section['section']}\n"
            f"Listed topic: {section['topic'].strip()}\nCourse description unavailable. "
            "This topic applies only to this section in the stored schedule; availability is not live.",
            **metadata, document_type="section_topic", evidence_type="section_topic",
            section="Section topic", term=section["term"], term_name=section["term_name"],
            class_number=section["class_number"], section_code=section["section"],
        ))
    return result


def extract_courses(database=DATABASE):
    database = Path(database).resolve()
    try:
        reference = str(database.relative_to(ROOT))
    except ValueError:
        reference = str(database)
    records, skipped, missing = [], [], []
    codes = Counter()
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("BEGIN")
        rows = connection.execute(
            "SELECT course_id, code, subject, title, description, administrative "
            "FROM courses ORDER BY course_id, code"
        )
        for row in rows:
            codes[row["code"]] += 1
            reason = None
            if row["administrative"]:
                reason = "administrative_placeholder"
            elif not (row["description"] or "").strip():
                fallbacks = missing_description_passages(connection, row, reference)
                records.extend(fallbacks)
                missing.append({"course_id": row["course_id"], "code": row["code"],
                                "passage_ids": [r["id"] for r in fallbacks]})
                if fallbacks:
                    continue
                reason = "missing_description"
            if reason:
                skipped.append({"course_id": row["course_id"], "code": row["code"], "reason": reason})
                continue
            code, title = row["code"], row["title"]
            records.append(record(
                f"course:{row['course_id']}:{code.replace(' ', '-')}:description",
                f"{code}: {title}\nSection: Course description\n\n{row['description'].strip()}",
                document_type="course_description", source_id="sqlite-course-catalog",
                source_reference=reference, title=f"{code}: {title}",
                section="Course description", section_order=1,
                course_id=row["course_id"], code=code, subject=row["subject"],
                description_status="available", evidence_type="description",
            ))
    validate(records)  # Includes ID collision detection; never silently discard listings.
    report = {
        "source_reference": reference,
        "total_listings": sum(codes.values()), "exported_passages": len(records),
        "exported_listings": len({(r["metadata"]["course_id"], r["metadata"]["code"]) for r in records}),
        "passage_counts": dict(Counter(r["metadata"]["evidence_type"] for r in records)),
        "missing_descriptions": missing,
        "skipped_listings": skipped,
        "duplicate_codes": {code: count for code, count in sorted(codes.items()) if count > 1},
        "scope": "Descriptions, informative titles, and stored section topics; no inferred content or live availability.",
    }
    return records, report


def main():
    records, report = extract_courses()
    courses = OUTPUT / "passages/courses"
    reports = courses / "reports"
    courses.mkdir(parents=True, exist_ok=True)
    reports.mkdir(parents=True, exist_ok=True)
    (courses / "courses.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")
    (reports / "course-extraction-report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {len(records)} passages from {report['exported_listings']} of {report['total_listings']} listings; "
          f"skipped {len(report['skipped_listings'])}. See knowledge/passages/courses/reports/course-extraction-report.json.")


if __name__ == "__main__":
    main()
