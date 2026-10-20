"""Export catalog descriptions for embedding; no model or network access."""
from collections import Counter
from contextlib import closing
import json
from pathlib import Path
import sqlite3

from prepare_knowledge_samples import ROOT, OUTPUT, record, validate

DATABASE = ROOT / "database/course_advising.db"


def extract_courses(database=DATABASE):
    database = Path(database).resolve()
    try:
        reference = str(database.relative_to(ROOT))
    except ValueError:
        reference = str(database)
    records, skipped = [], []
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
            ))
    validate(records)  # Includes ID collision detection; never silently discard listings.
    report = {
        "source_reference": reference,
        "total_listings": sum(codes.values()), "exported_passages": len(records),
        "skipped_listings": skipped,
        "duplicate_codes": {code: count for code, count in sorted(codes.items()) if count > 1},
        "scope": "Catalog descriptions only; no term offerings, seats, or eligibility claims.",
    }
    return records, report


def main():
    records, report = extract_courses()
    OUTPUT.mkdir(exist_ok=True)
    (OUTPUT / "courses.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")
    (OUTPUT / "course_extraction_report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {len(records)} of {report['total_listings']} listings; "
          f"skipped {len(report['skipped_listings'])}. See knowledge/course_extraction_report.json.")


if __name__ == "__main__":
    main()
