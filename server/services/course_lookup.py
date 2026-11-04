"""Read-only course lookup. Run with python3 -m server.course_lookup."""

import argparse
import json
from pathlib import Path
import sqlite3


from server.config import database_path
from server.stores import catalog_store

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

    fetched = catalog_store.fetch_course_details(code, term, db_path)
    if fetched["term"] is None:
        result["status"] = "term_not_found"
        return result
    result["term"] = fetched["term"]
    if not fetched["courses"]:
        result["status"] = "course_not_found"
        return result

    for course in fetched["courses"]:
        prerequisites = course.pop("prerequisites")
        sections = course.pop("sections")
        result["matches"].append({
            "course": course,
            "prerequisites": prerequisites[0] if prerequisites else None,
            "sections": sections,
            "status": "ok" if sections else "no_sections",
        })
    result["status"] = "ok" if any(m["sections"] for m in result["matches"]) else "no_sections"
    return result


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
