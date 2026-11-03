#!/usr/bin/env python3
"""
Initialize or migrate database/requirements.db from requirements_schema.sql.

Usage:
    python3 -m database.init_requirements_db
    # or, from the repo root:
    python3 database/init_requirements_db.py

Modeled on database/init_user_db.py's own pattern: unlike build_db.py, this
NEVER drops the database. If requirements.db doesn't exist, it's created
fresh from requirements_schema.sql and seeded from requirement_seeds.json --
every `programs` row and every `requirement_lines` row hand-authored there
(the Gettysburg Curriculum's 1 program/12 lines plus one entry per
real-world major/minor, story 4.3). If it already exists, the seed re-runs
with INSERT OR IGNORE keyed on each table's primary key, so existing rows
are left untouched -- idempotent and non-destructive, safe to re-run
repeatedly, and self-healing if a row was ever missing. `main()` can also
migrate an existing `requirement_lines` table from an older shape into the
current one (see `_migrate_requirement_lines_schema`), not just insert
missing rows.
"""

import json
import re
import sqlite3
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATABASE_DIR = REPO_ROOT / "database"
SCHEMA_PATH = DATABASE_DIR / "requirements_schema.sql"
DB_PATH = DATABASE_DIR / "requirements.db"
SEED_DATA_PATH = DATABASE_DIR / "requirement_seeds.json"


def _load_seed_data(seed_data_path=SEED_DATA_PATH):
    """Load `requirement_seeds.json`'s `programs`/`requirement_lines` lists
    (story 4.3) -- the single external seed source every program's rows
    live in, replacing the old per-program Python literals. Any
    `ambiguous_programs` entries are ignored here (that list is a human-
    facing audit log, not seeded into the DB).

    Raises `RuntimeError` naming the file and the underlying problem if
    the file is missing or isn't valid JSON, instead of letting a raw
    `FileNotFoundError`/`json.JSONDecodeError` traceback surface at import
    time with no indication of which file or why.
    """
    try:
        raw = Path(seed_data_path).read_text(encoding="utf-8")
    except OSError as exc:
        raise RuntimeError(f"Could not read seed data file {seed_data_path}: {exc}") from exc
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Seed data file {seed_data_path} is not valid JSON: {exc}") from exc
    return data.get("programs", []), data.get("requirement_lines", [])


_SEED_PROGRAMS, _SEED_LINES = _load_seed_data()

# `SEED_PROGRAM`/`SEED_LINES` stay defined as the Gettysburg-Curriculum-only
# subset of the loaded JSON (filtered by `program_id == 'curriculum'`), so
# tests/test_init_requirements_db.py's existing imports of those two names
# keep working with zero changes there. `SEED_LINES` here is a list (the
# curriculum has exactly one program row); `SEED_PROGRAM` is the one dict.
SEED_PROGRAM = next(
    (p for p in _SEED_PROGRAMS if p.get("program_id") == "curriculum"), None
)
SEED_LINES = [l for l in _SEED_LINES if l.get("program_id") == "curriculum"]


def _seed(conn):
    """Insert every `programs` row and every `requirement_lines` row from
    `requirement_seeds.json`, ignoring (not overwriting) any that already
    exist by primary key. Returns True if any row was newly inserted.
    """
    changed = False

    for program in _SEED_PROGRAMS:
        cursor = conn.execute(
            """INSERT OR IGNORE INTO programs (program_id, program_type, title, source_url)
               VALUES (:program_id, :program_type, :title, :source_url)""",
            {
                "program_id": program.get("program_id"),
                "program_type": program.get("program_type"),
                "title": program.get("title"),
                "source_url": program.get("source_url"),
            },
        )
        if cursor.rowcount:
            changed = True

    for line in _SEED_LINES:
        params = {
            "id": line.get("id"),
            "program_id": line.get("program_id"),
            "requirement_name": line.get("requirement_name"),
            "resolution_kind": line.get("resolution_kind"),
            "satisfying_courses": (
                json.dumps(line["satisfying_courses"])
                if line.get("satisfying_courses") is not None
                else None
            ),
            "satisfying_attribute": line.get("satisfying_attribute"),
            "satisfying_value": line.get("satisfying_value"),
            "satisfying_subject": line.get("satisfying_subject"),
            "satisfying_min_number": line.get("satisfying_min_number"),
            "satisfying_max_number": line.get("satisfying_max_number"),
            "min_count": line.get("min_count", 1),
            "official_text": line.get("official_text"),
            "source_url": line.get("source_url"),
        }
        try:
            cursor = conn.execute(
                """INSERT OR IGNORE INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_courses, satisfying_attribute, satisfying_value,
                    satisfying_subject, satisfying_min_number, satisfying_max_number,
                    min_count, official_text, source_url)
                   VALUES
                   (:id, :program_id, :requirement_name, :resolution_kind,
                    :satisfying_courses, :satisfying_attribute, :satisfying_value,
                    :satisfying_subject, :satisfying_min_number, :satisfying_max_number,
                    :min_count, :official_text, :source_url)""",
                params,
            )
        except (sqlite3.IntegrityError, KeyError) as exc:
            raise type(exc)(f"requirement_lines row {params.get('id')!r}: {exc}") from exc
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


def _migrate_requirement_lines_schema(conn, schema_sql):
    """Rebuild an old-shape `requirement_lines` table (pre-'subject_range',
    missing `satisfying_min_number`/`satisfying_max_number`) into the
    current shape, preserving every existing row unchanged.

    SQLite can't add or modify a table-level CHECK constraint on an
    existing table via `ALTER TABLE` -- the CHECK extended with the new
    `'subject_range'` OR-branch means a plain `ADD COLUMN` (the pattern
    init_user_db.py's own `_migrate_chat_sessions` uses for columns with
    no table-level CHECK) won't do here. Instead: build the new table
    under a scratch name using the canonical `CREATE TABLE` text read back
    from a throwaway in-memory connection (never hand-duplicated here),
    copy the 11 old columns across, drop the old table, and rename the
    new one into place. A `PRAGMA foreign_key_check` right after the swap
    guards against the rebuild silently breaking `requirement_lines`'s own
    `program_id` FK -- nothing today references `requirement_lines` itself,
    but the check is cheap insurance against that changing later.

    Returns False (a no-op) if the table is already current shape.
    """
    columns = {row[1] for row in conn.execute("PRAGMA table_info(requirement_lines)")}
    if not columns or "satisfying_min_number" in columns:
        return False

    print("  requirement_lines: migrating to the 4-kind schema (adding subject_range support)...")

    scratch = sqlite3.connect(":memory:")
    try:
        scratch.executescript(schema_sql)
        row = scratch.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='requirement_lines'"
        ).fetchone()
    finally:
        scratch.close()
    if row is None:
        raise RuntimeError("requirement_lines not found in schema_sql")
    new_create_sql = row[0]

    conn.execute(new_create_sql.replace("requirement_lines", "requirement_lines_new", 1))
    conn.execute(
        """INSERT INTO requirement_lines_new
           (id, program_id, requirement_name, resolution_kind,
            satisfying_courses, satisfying_attribute, satisfying_value,
            satisfying_subject, min_count, official_text, source_url)
           SELECT id, program_id, requirement_name, resolution_kind,
                  satisfying_courses, satisfying_attribute, satisfying_value,
                  satisfying_subject, min_count, official_text, source_url
           FROM requirement_lines"""
    )
    conn.execute("DROP TABLE requirement_lines")
    conn.execute("ALTER TABLE requirement_lines_new RENAME TO requirement_lines")

    bad_fk_rows = conn.execute("PRAGMA foreign_key_check(requirement_lines)").fetchall()
    if bad_fk_rows:
        raise RuntimeError(
            f"requirement_lines migration left {len(bad_fk_rows)} foreign-key violation(s): {bad_fk_rows}"
        )

    return True


def main(db_path=DB_PATH, schema_path=SCHEMA_PATH):
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db_existed = db_path.exists()

    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        print(f"{db_path} {'exists' if db_existed else 'does not exist yet'} -- ensuring schema...")
        schema_sql = Path(schema_path).read_text(encoding="utf-8")
        if _ensure_schema(conn, schema_sql):
            print("Schema created (or repaired -- a table was missing).")

        if _migrate_requirement_lines_schema(conn, schema_sql):
            conn.commit()
            print("Migration complete.")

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
