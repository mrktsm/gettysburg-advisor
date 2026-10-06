#!/usr/bin/env python3
"""
Initialize database/user_data.db from user_schema.sql.

Usage:
    python3 -m database.init_user_db
    # or, from the repo root:
    python3 database/init_user_db.py

Unlike build_db.py, this NEVER drops the database — it only creates
database/user_data.db if it doesn't already exist, so a catalog rebuild
(build_db.py, which drops course_advising.db) never touches student data.
"""

import sqlite3
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATABASE_DIR = REPO_ROOT / "database"
SCHEMA_PATH = DATABASE_DIR / "user_schema.sql"
DB_PATH = DATABASE_DIR / "user_data.db"


def main():
    if DB_PATH.exists():
        print(f"{DB_PATH} already exists — leaving it alone.")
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