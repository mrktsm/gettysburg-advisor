#!/usr/bin/env python3
"""
Initialize or migrate database/user_data.db from user_schema.sql.

Usage:
    python3 -m database.init_user_db
    # or, from the repo root:
    python3 database/init_user_db.py

Unlike build_db.py, this NEVER drops the database. If user_data.db doesn't
exist, it's created fresh from user_schema.sql. If it already exists, this
is migration-aware: it checks for columns added to the schema since the file
was created and adds any that are missing, so a schema change never requires
a manual delete-and-reinit. Either way this is idempotent and non-destructive
— safe to run repeatedly.
"""

import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATABASE_DIR = REPO_ROOT / "database"
SCHEMA_PATH = DATABASE_DIR / "user_schema.sql"
DB_PATH = DATABASE_DIR / "user_data.db"


def _columns(conn, table):
    return {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}


def _migrate_chat_sessions(conn):
    """Add token/last_active_at to an existing chat_sessions table if missing,
    and backfill any row still missing a value in either column.

    SQLite can't add a UNIQUE or NOT-NULL-without-default column to a table
    that may already have rows, so columns are added plain and backfilled,
    with uniqueness enforced by a separate index — equivalent in behavior to
    the column-level constraints a fresh create gets from user_schema.sql.

    SQLite autocommits each ALTER TABLE independently of this function's
    backfill and the caller's final commit, so an interruption between the
    ALTER and the commit can leave a column present but NULL on existing
    rows. Backfill is therefore gated on `IS NULL`, not on whether the
    column had to be added this run, so a later run always self-heals any
    row an earlier, interrupted run left half-migrated.
    """
    columns = _columns(conn, "chat_sessions")
    changed = False

    if "token" not in columns:
        print("  chat_sessions: adding token column...")
        conn.execute("ALTER TABLE chat_sessions ADD COLUMN token TEXT")
        changed = True

    missing_token_ids = [row[0] for row in conn.execute(
        "SELECT id FROM chat_sessions WHERE token IS NULL"
    )]
    if missing_token_ids:
        print(f"  chat_sessions: backfilling {len(missing_token_ids)} row(s) missing a token...")
        for row_id in missing_token_ids:
            conn.execute(
                "UPDATE chat_sessions SET token = ? WHERE id = ?",
                (secrets.token_urlsafe(32), row_id),
            )
        changed = True
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_sessions_token ON chat_sessions(token)"
    )

    if "last_active_at" not in columns:
        print("  chat_sessions: adding last_active_at column...")
        conn.execute("ALTER TABLE chat_sessions ADD COLUMN last_active_at TEXT")
        changed = True

    missing_last_active_ids = [row[0] for row in conn.execute(
        "SELECT id FROM chat_sessions WHERE last_active_at IS NULL"
    )]
    if missing_last_active_ids:
        print(f"  chat_sessions: backfilling {len(missing_last_active_ids)} row(s) missing last_active_at...")
        now = datetime.now(timezone.utc).isoformat()
        for row_id in missing_last_active_ids:
            conn.execute(
                "UPDATE chat_sessions SET last_active_at = COALESCE(started_at, ?) WHERE id = ?",
                (now, row_id),
            )
        changed = True

    return changed


def _migrate_intake_profiles_name(conn):
    """Add `intake_profiles.name` if an existing database predates it.

    Nullable, no CHECK, no UNIQUE -- a plain `ALTER TABLE ADD COLUMN` is
    the whole migration, no backfill dance needed (unlike
    `_migrate_chat_sessions`'s token/last_active_at, which both needed a
    real value on every existing row).
    """
    if "name" in _columns(conn, "intake_profiles"):
        return False
    print("  intake_profiles: adding name column...")
    conn.execute("ALTER TABLE intake_profiles ADD COLUMN name TEXT")
    return True


def _migrate_profile_courses(conn):
    """Add the `profile_courses` table if an existing database predates it.

    A brand-new table, never a column added to one with existing rows, so
    `CREATE TABLE IF NOT EXISTS` is the whole migration — no backfill dance
    like `_migrate_chat_sessions` needed.
    """
    print("  profile_courses: creating table...")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS profile_courses (
            id              INTEGER PRIMARY KEY,
            profile_id      INTEGER NOT NULL REFERENCES intake_profiles(id) ON DELETE CASCADE,
            course_id       TEXT NOT NULL,
            code            TEXT NOT NULL,
            status          TEXT NOT NULL CHECK (status IN ('completed', 'current')),
            UNIQUE (profile_id, course_id, code)
        )
    """)
    return True


def _migrate(conn):
    """Bring an existing database up to date with schema changes made since
    it was created. Safe to call repeatedly; a no-op once caught up.
    """
    tables = {row[0] for row in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    )}
    changed = False
    if "chat_sessions" in tables:
        changed = _migrate_chat_sessions(conn) or changed
    if "intake_profiles" in tables:
        changed = _migrate_intake_profiles_name(conn) or changed
    if "profile_courses" not in tables:
        changed = _migrate_profile_courses(conn) or changed
    return changed


def main():
    if DB_PATH.exists():
        print(f"{DB_PATH} already exists — checking for missing columns...")
        conn = sqlite3.connect(DB_PATH)
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            if _migrate(conn):
                conn.commit()
                print("Migration complete.")
            else:
                print("Already up to date — leaving it alone.")
        finally:
            conn.close()
        return

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")

    print("Creating schema...")
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    conn.commit()

    print("\nDone. Tables created:")
    for (name,) in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ):
        print(f"  {name}")

    conn.close()


if __name__ == "__main__":
    main()
