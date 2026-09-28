#!/usr/bin/env python3
"""
Build database/course_advising.db from the scraped JSON in data/.

Usage:
    python3 -m database.build_db
    # or, from the repo root:
    python3 database/build_db.py

Always rebuilds from scratch: drops any existing database/course_advising.db
and reloads everything from schema.sql + data/, so it's safe to re-run after
a fresh scrape (e.g. after `scraper.scrape --refresh`).
"""

import json
import sqlite3
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"
DATABASE_DIR = REPO_ROOT / "database"
SCHEMA_PATH = DATABASE_DIR / "schema.sql"
DB_PATH = DATABASE_DIR / "course_advising.db"

PREREQ_CODE_FIELDS = [
    ("prerequisite_course_codes", "prerequisite"),
    ("recommended_course_codes", "recommended"),
    ("corequisite_course_codes", "corequisite"),
    ("credit_exclusion_course_codes", "credit_exclusion"),
    ("unresolved_course_codes", "unresolved"),
]


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def flatten_components(components):
    """[{'type': 'Lecture', 'optional': False}, ...] -> 'Lecture, Laboratory (optional)'"""
    parts = []
    for c in components:
        label = c["type"]
        if c.get("optional"):
            label += " (optional)"
        parts.append(label)
    return ", ".join(parts) if parts else None


def flatten_text_list(items):
    return ", ".join(items) if items else None


def build_schema(conn):
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))


def load_terms(conn):
    term_dirs = sorted(p for p in (DATA_DIR / "terms").iterdir() if p.is_dir())
    for term_dir in term_dirs:
        meta = load_json(term_dir / "meta.json")
        conn.execute(
            "INSERT INTO terms (term, term_name, career) VALUES (?, ?, ?)",
            (meta["term"], meta["term_name"], meta.get("career")),
        )
    return [d.name for d in term_dirs]


def load_subjects(conn):
    subjects = load_json(DATA_DIR / "catalog" / "subjects.json")
    conn.executemany(
        "INSERT OR IGNORE INTO subjects (code, name) VALUES (:code, :name)",
        subjects,
    )


def load_attribute_values(conn, courses):
    """attribute_values has no source file of its own -- assemble it from
    every unique (attribute, value) pair seen across all course records."""
    seen = {}
    for course in courses:
        for attr in course.get("attributes", []):
            key = (attr["attribute"], attr.get("value"))
            if key not in seen:
                seen[key] = (attr.get("attribute_descr"), attr.get("value_descr"))
    rows = [
        {"attribute": a, "attribute_descr": descr, "value": v, "value_descr": vdescr}
        for (a, v), (descr, vdescr) in seen.items()
    ]
    conn.executemany(
        """INSERT OR IGNORE INTO attribute_values
           (attribute, attribute_descr, value, value_descr)
           VALUES (:attribute, :attribute_descr, :value, :value_descr)""",
        rows,
    )


def load_courses(conn, courses):
    for course in courses:
        course_id, code = course["course_id"], course["code"]

        conn.execute(
            """INSERT INTO courses
               (course_id, code, subject, catalog_number, title, description,
                credits_min, credits_max, grading_basis, components,
                administrative, catalog_effective_date, listing_effective_date)
               VALUES
               (:course_id, :code, :subject, :catalog_number, :title, :description,
                :credits_min, :credits_max, :grading_basis, :components,
                :administrative, :catalog_effective_date, :listing_effective_date)""",
            {
                "course_id": course_id,
                "code": code,
                "subject": course["subject"],
                "catalog_number": course["catalog_number"],
                "title": course["title"],
                "description": course.get("description"),
                "credits_min": course.get("credits_min"),
                "credits_max": course.get("credits_max"),
                "grading_basis": course.get("grading_basis"),
                "components": flatten_components(course.get("components", [])),
                "administrative": int(bool(course.get("administrative"))),
                "catalog_effective_date": course.get("catalog_effective_date"),
                "listing_effective_date": course.get("listing_effective_date"),
            },
        )

        for attr in course.get("attributes", []):
            conn.execute(
                """INSERT INTO course_attributes (course_id, code, attribute, value)
                   VALUES (?, ?, ?, ?)""",
                (course_id, code, attr["attribute"], attr.get("value")),
            )

        for cross_code in course.get("cross_listings", []):
            conn.execute(
                """INSERT INTO course_cross_listings (course_id, code, cross_listed_code)
                   VALUES (?, ?, ?)""",
                (course_id, code, cross_code),
            )

        prereq = course.get("prerequisites") or {}
        conn.execute(
            """INSERT INTO course_prerequisites
               (course_id, code, enforced_text, enforced_type,
                catalog_prerequisite_text, catalog_corequisite_text, catalog_exclusion_text)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                course_id, code,
                prereq.get("enforced_text"), prereq.get("enforced_type"),
                prereq.get("catalog_prerequisite_text"),
                prereq.get("catalog_corequisite_text"),
                prereq.get("catalog_exclusion_text"),
            ),
        )
        for field_name, relation_type in PREREQ_CODE_FIELDS:
            for related_code in prereq.get(field_name, []):
                conn.execute(
                    """INSERT INTO course_prerequisite_codes
                       (course_id, code, relation_type, related_code) VALUES (?, ?, ?, ?)""",
                    (course_id, code, relation_type, related_code),
                )

        for offering in course.get("offerings", []):
            cur = conn.execute(
                """INSERT INTO course_offerings
                   (course_id, code, offer_number, academic_group, career, campus)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (
                    course_id, code, offering["offer_number"],
                    offering.get("academic_group"), offering.get("career"),
                    offering.get("campus"),
                ),
            )
            offering_id = cur.lastrowid
            for term in offering.get("terms_open", []):
                conn.execute(
                    "INSERT INTO course_offering_terms_open (offering_id, term) VALUES (?, ?)",
                    (offering_id, term),
                )


def load_sections(conn, term, known_courses):
    sections = load_json(DATA_DIR / "terms" / term / "sections.json")
    skipped = 0

    for sec in sections:
        key = (sec["course_id"], sec["course_code"])
        if key not in known_courses:
            skipped += 1
            continue

        details = sec.get("details") or {}
        conn.execute(
            """INSERT INTO sections
               (term, class_number, course_id, course_code, section, title, topic,
                component, section_type, credits, status, class_status,
                enrollment_section, session, session_code, printed_in_schedule,
                capacity, enrolled, seats_available, waitlist_capacity, waitlist_total,
                start_date, end_date, combined_section, required_components,
                class_notes, subject_notes, add_consent, drop_consent,
                enrollment_requirements, requirement_designation, class_attributes_text,
                grading_basis, instruction_mode, textbooks)
               VALUES
               (:term, :class_number, :course_id, :course_code, :section, :title, :topic,
                :component, :section_type, :credits, :status, :class_status,
                :enrollment_section, :session, :session_code, :printed_in_schedule,
                :capacity, :enrolled, :seats_available, :waitlist_capacity, :waitlist_total,
                :start_date, :end_date, :combined_section, :required_components,
                :class_notes, :subject_notes, :add_consent, :drop_consent,
                :enrollment_requirements, :requirement_designation, :class_attributes_text,
                :grading_basis, :instruction_mode, :textbooks)""",
            {
                "term": sec["term"],
                "class_number": sec["class_number"],
                "course_id": sec["course_id"],
                "course_code": sec["course_code"],
                "section": sec["section"],
                "title": sec.get("title"),
                "topic": sec.get("topic"),
                "component": sec.get("component"),
                "section_type": sec.get("section_type"),
                "credits": sec.get("credits"),
                "status": sec.get("status"),
                "class_status": sec.get("class_status"),
                "enrollment_section": int(bool(sec.get("enrollment_section"))),
                "session": sec.get("session"),
                "session_code": sec.get("session_code"),
                "printed_in_schedule": int(bool(sec.get("printed_in_schedule"))),
                "capacity": sec.get("capacity"),
                "enrolled": sec.get("enrolled"),
                "seats_available": sec.get("seats_available"),
                "waitlist_capacity": sec.get("waitlist_capacity"),
                "waitlist_total": sec.get("waitlist_total"),
                "start_date": sec.get("start_date"),
                "end_date": sec.get("end_date"),
                "combined_section": int(bool(sec.get("combined_section"))),
                "required_components": flatten_text_list(details.get("required_components", [])),
                "class_notes": details.get("class_notes"),
                "subject_notes": details.get("subject_notes"),
                "add_consent": details.get("add_consent"),
                "drop_consent": details.get("drop_consent"),
                "enrollment_requirements": details.get("enrollment_requirements"),
                "requirement_designation": details.get("requirement_designation"),
                "class_attributes_text": details.get("class_attributes_text"),
                "grading_basis": details.get("grading_basis"),
                "instruction_mode": details.get("instruction_mode"),
                "textbooks": details.get("textbooks"),
            },
        )

        term_val, class_number = sec["term"], sec["class_number"]

        for name in sec.get("instructors", []):
            conn.execute(
                """INSERT INTO section_instructors (term, class_number, instructor_name)
                   VALUES (?, ?, ?)""",
                (term_val, class_number, name),
            )

        for meeting in sec.get("meetings", []):
            cur = conn.execute(
                """INSERT INTO section_meetings
                   (term, class_number, tba, start_time, end_time, building_code,
                    room, location, instructor, start_date, end_date)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    term_val, class_number, int(bool(meeting.get("tba"))),
                    meeting.get("start_time"), meeting.get("end_time"),
                    meeting.get("building_code"), meeting.get("room"),
                    meeting.get("location"), meeting.get("instructor"),
                    meeting.get("start_date"), meeting.get("end_date"),
                ),
            )
            meeting_id = cur.lastrowid
            for day in meeting.get("days", []):
                conn.execute(
                    "INSERT INTO meeting_days (meeting_id, day) VALUES (?, ?)",
                    (meeting_id, day),
                )

        for attr in sec.get("attributes", []):
            conn.execute(
                """INSERT INTO section_attributes (term, class_number, attribute, value)
                   VALUES (?, ?, ?, ?)""",
                (term_val, class_number, attr["attribute"], attr.get("value")),
            )

        for rs in sec.get("reserved_seats", []):
            conn.execute(
                """INSERT INTO section_reserved_seats
                   (term, class_number, group_name, capacity, enrolled)
                   VALUES (?, ?, ?, ?, ?)""",
                (term_val, class_number, rs["group"], rs.get("capacity"), rs.get("enrolled")),
            )

    if skipped:
        print(f"  ! skipped {skipped} section(s) in term {term}: course not found in catalog")


def main():
    if DB_PATH.exists():
        DB_PATH.unlink()
    journal = DB_PATH.with_suffix(".db-journal")
    if journal.exists():
        journal.unlink()

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")

    print("Building schema...")
    build_schema(conn)

    print("Loading terms...")
    term_codes = load_terms(conn)

    print("Loading subjects...")
    load_subjects(conn)

    print("Loading catalog courses...")
    catalog_courses = load_json(DATA_DIR / "catalog" / "courses.json")
    load_attribute_values(conn, catalog_courses)
    load_courses(conn, catalog_courses)

    known_courses = {(c["course_id"], c["code"]) for c in catalog_courses}
    for term in term_codes:
        print(f"Loading sections for term {term}...")
        load_sections(conn, term, known_courses)

    conn.commit()

    print("\nDone. Row counts:")
    for (name,) in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ):
        count = conn.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0]
        print(f"  {name}: {count}")

    conn.close()


if __name__ == "__main__":
    main()
