"""Read-only course lookup. Run with python3 -m backend.course_lookup."""

import argparse
import json
from pathlib import Path
import sqlite3


from backend.config import database_path
from backend.db import connect_readonly

DATABASE = database_path()


def get_course_details(code, term, *, db_path=DATABASE):
    """Return every exact-code listing with its own facts and term-specific sections.

    Status includes: ok, course_not_found, term_not_found, or no_sections.
    Invalid inputs raise ValueError; database failures raise sqlite3.Error.
    Missing prerequisite text means unknown, never proof of no prerequisites.
    """
    for name, value in (("code", code), ("term", term)):
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"{name} must be a non-empty string")
    code, term = " ".join(code.upper().split()), term.strip()
    result = {"status": None, "code": code, "term": {"term": term}, "matches": []}
    connection = connect_readonly(db_path)
    
    try:
        # A consistent snapshot across the separate one-to-many queries.
        connection.execute("BEGIN")
        def rows(sql, parameters):
            return [dict(row) for row in connection.execute(sql, parameters)]

        terms = rows("SELECT term, term_name FROM terms WHERE term = ?", (term,))
        if not terms:
            result["status"] = "term_not_found"
            return result
        result["term"] = terms[0]
        courses = rows("SELECT * FROM courses WHERE code = ? COLLATE NOCASE ORDER BY course_id, code",
                       (code,))
        if not courses:
            result["status"] = "course_not_found"
            return result
        for course in courses:
            course_id, listing_code = course["course_id"], course["code"]
            prerequisites = rows(
                "SELECT enforced_text, enforced_type, catalog_prerequisite_text, "
                "catalog_corequisite_text, catalog_exclusion_text "
                "FROM course_prerequisites WHERE course_id = ? AND code = ?",
                (course_id, listing_code))
            sections = rows(
                "SELECT * FROM sections WHERE course_id = ? AND course_code = ? "
                "AND term = ? ORDER BY class_number", (course_id, listing_code, term))

            for section in sections:
                key = (term, section["class_number"])
                section["instructors"] = [row["instructor_name"] for row in rows(
                    "SELECT instructor_name FROM section_instructors "
                    "WHERE term = ? AND class_number = ? ORDER BY id", key)]
                section["meetings"] = rows(
                    "SELECT * FROM section_meetings WHERE term = ? AND class_number = ? "
                    "ORDER BY id", key)
                for meeting in section["meetings"]:
                    meeting["days"] = [row["day"] for row in rows(
                        "SELECT day FROM meeting_days WHERE meeting_id = ? "
                        "ORDER BY CASE day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 "
                        "WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 "
                        "WHEN 'Sat' THEN 6 WHEN 'Sun' THEN 7 ELSE 8 END, day",
                        (meeting["id"],))]
            result["matches"].append({
                "course": course,
                "prerequisites": prerequisites[0] if prerequisites else None,
                "sections": sections,
                "status": "ok" if sections else "no_sections",
            })
        result["status"] = "ok" if any(m["sections"] for m in result["matches"]) else "no_sections"
        return result
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("code")
    parser.add_argument("term")
    parser.add_argument("--database", type=Path, default=DATABASE)
    args = parser.parse_args()
    try:
        result = get_course_details(args.code, args.term,
                                    db_path=args.database)
    except (ValueError, sqlite3.Error) as exc:
        parser.exit(1, f"Course lookup failed: {exc}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
