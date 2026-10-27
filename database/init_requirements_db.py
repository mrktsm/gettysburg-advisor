#!/usr/bin/env python3
"""
Initialize or migrate database/requirements.db from requirements_schema.sql.

Usage:
    python3 -m database.init_requirements_db
    # or, from the repo root:
    python3 database/init_requirements_db.py

Modeled on database/init_user_db.py's own pattern: unlike build_db.py, this
NEVER drops the database. If requirements.db doesn't exist, it's created
fresh from requirements_schema.sql and seeded with the one `programs` row
and all 12 real Gettysburg Curriculum `requirement_lines` rows this story
hand-authors. If it already exists, the seed re-runs with INSERT OR IGNORE
keyed on each table's primary key, so existing rows are left untouched --
idempotent and non-destructive, safe to re-run repeatedly, and self-healing
if a row was ever missing.
"""

import json
import re
import sqlite3
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATABASE_DIR = REPO_ROOT / "database"
SCHEMA_PATH = DATABASE_DIR / "requirements_schema.sql"
DB_PATH = DATABASE_DIR / "requirements.db"

CHECKSHEET_URL = "https://www.gettysburg.edu/academics/curriculum/checksheet"

SEED_PROGRAM = {
    "program_id": "curriculum",
    "program_type": "curriculum",
    "title": "Gettysburg Curriculum",
    "source_url": CHECKSHEET_URL,
}

# All 12 real Gettysburg Curriculum line items (confirmed against the real,
# installed course_advising.db -- see this story's spec for the per-line
# verification). `satisfying_courses` is only ever a JSON array of course
# codes, never used by these real rows (resolution_kind='courses' is
# exercised only by a synthetic fixture in tests/test_requirement_store.py).
SEED_LINES = [
    {
        "id": "curriculum:first-year-writing",
        "requirement_name": "First-Year Writing",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GWRT",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "First-Year Writing (1 course)",
    },
    {
        "id": "curriculum:first-year-data-and-society",
        "requirement_name": "First-Year Data & Society",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GDS",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "First-Year Data & Society (1 course)",
    },
    {
        # Subject match, not a tag -- confirmed distinct from the
        # already-GBC-tagged FYS-W/FYS-DS seminar variants, which
        # separately satisfy First-Year Writing/Data & Society instead.
        "id": "curriculum:first-year-seminar",
        "requirement_name": "First-Year Seminar",
        "resolution_kind": "subject",
        "satisfying_attribute": None,
        "satisfying_value": None,
        "satisfying_subject": "FYS",
        "min_count": 1,
        "official_text": "First-Year Seminar (1 course)",
    },
    {
        "id": "curriculum:sophomore-year-seminar",
        "requirement_name": "Sophomore Year Seminar: Communities & Change",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GSYS",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Sophomore Year Seminar: Communities & Change (1 course)",
    },
    {
        "id": "curriculum:arts",
        "requirement_name": "Arts",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GATS",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Arts (1 course)",
    },
    {
        "id": "curriculum:humanities",
        "requirement_name": "Humanities",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GHUM",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Humanities (1 course)",
    },
    {
        "id": "curriculum:formal-science",
        "requirement_name": "Formal Science",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GFS",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Formal Science (1 course)",
    },
    {
        "id": "curriculum:natural-science-with-lab",
        "requirement_name": "Natural Science with Lab",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GNSL",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Natural Science with lab (1 course)",
    },
    {
        "id": "curriculum:social-science",
        "requirement_name": "Social Science",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GSS",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Social Science (1 course)",
    },
    {
        "id": "curriculum:identities-and-cultures",
        "requirement_name": "Identities & Cultures",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GIC",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Identities & Cultures (1 course)",
    },
    {
        "id": "curriculum:race-power-and-equity",
        "requirement_name": "Race, Power, & Equity",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GRPE",
        "satisfying_subject": None,
        "min_count": 1,
        "official_text": "Race, Power, & Equity (1 course)",
    },
    {
        # min_count=2: the "same language, in sequence" nuance is a known
        # v1 simplification, not encoded here -- see this story's spec.
        "id": "curriculum:non-native-language",
        "requirement_name": "Non-Native Language",
        "resolution_kind": "attribute",
        "satisfying_attribute": "GBC",
        "satisfying_value": "GSL",
        "satisfying_subject": None,
        "min_count": 2,
        "official_text": "Non-Native Language (2 courses in sequence in the same language)",
    },
]


def _seed(conn):
    """Insert the `curriculum` program row and all 12 line rows, ignoring
    (not overwriting) any that already exist by primary key. Returns True
    if any row was newly inserted.
    """
    changed = False

    cursor = conn.execute(
        """INSERT OR IGNORE INTO programs (program_id, program_type, title, source_url)
           VALUES (:program_id, :program_type, :title, :source_url)""",
        SEED_PROGRAM,
    )
    if cursor.rowcount:
        changed = True

    for line in SEED_LINES:
        params = {
            "id": line["id"],
            "program_id": SEED_PROGRAM["program_id"],
            "requirement_name": line["requirement_name"],
            "resolution_kind": line["resolution_kind"],
            "satisfying_courses": (
                json.dumps(line["satisfying_courses"])
                if line.get("satisfying_courses") is not None
                else None
            ),
            "satisfying_attribute": line["satisfying_attribute"],
            "satisfying_value": line["satisfying_value"],
            "satisfying_subject": line["satisfying_subject"],
            "min_count": line["min_count"],
            "official_text": line["official_text"],
            "source_url": CHECKSHEET_URL,
        }
        cursor = conn.execute(
            """INSERT OR IGNORE INTO requirement_lines
               (id, program_id, requirement_name, resolution_kind,
                satisfying_courses, satisfying_attribute, satisfying_value,
                satisfying_subject, min_count, official_text, source_url)
               VALUES
               (:id, :program_id, :requirement_name, :resolution_kind,
                :satisfying_courses, :satisfying_attribute, :satisfying_value,
                :satisfying_subject, :min_count, :official_text, :source_url)""",
            params,
        )
        if cursor.rowcount:
            changed = True

    return changed


def _ensure_schema(conn, schema_sql):
    """Create each `CREATE TABLE` statement in `schema_sql` whose target
    table doesn't already exist in `conn`; every other statement (e.g. the
    leading `PRAGMA`) always runs. Returns True if any table was created.

    This handles both a brand-new file (no tables exist -- everything
    runs) and a requirements.db that exists but is missing a table, e.g. a
    stale or partially-created file (only the missing one runs) --
    `CREATE TABLE` isn't `IF NOT EXISTS` in requirements_schema.sql, so a
    table that's already there must be skipped, not re-run.

    `--` line comments are stripped before splitting on `;` -- several of
    this schema's own column comments contain a literal semicolon (e.g.
    "set only when resolution_kind='courses'"), which would otherwise
    split a single CREATE TABLE statement into invalid fragments.
    """
    existing_tables = {row[0] for row in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    )}
    uncommented = re.sub(r"--[^\n]*", "", schema_sql)
    created_any = False
    for statement in uncommented.split(";"):
        statement = statement.strip()
        if not statement:
            continue
        match = re.match(r"CREATE TABLE\s+(\w+)", statement, re.IGNORECASE)
        if match and match.group(1) in existing_tables:
            continue
        conn.execute(statement)
        if match:
            created_any = True
    return created_any


def main(db_path=DB_PATH, schema_path=SCHEMA_PATH):
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db_existed = db_path.exists()

    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        print(f"{db_path} {'exists' if db_existed else 'does not exist yet'} -- ensuring schema...")
        if _ensure_schema(conn, Path(schema_path).read_text(encoding="utf-8")):
            print("Schema created (or repaired -- a table was missing).")

        if _seed(conn):
            conn.commit()
            print("Seed data inserted/updated.")
        else:
            print("Already up to date -- leaving it alone.")

        print("\nTables present:")
        for (name,) in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
        ):
            print(f"  {name}")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
