"""Contract checks for database/init_requirements_db.py: non-destructive,
idempotent creation of requirements.db with the `curriculum` program row
and all 12 real Gettysburg Curriculum requirement_lines rows, plus the
schema's own CHECK constraint on malformed rows.
"""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from database.init_requirements_db import SEED_LINES, SEED_PROGRAM, main

REPO_ROOT = Path(__file__).resolve().parents[1]
SCHEMA_PATH = REPO_ROOT / "database" / "requirements_schema.sql"


class InitRequirementsDbTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db_path = Path(self.directory.name) / "requirements_test.db"

    def _rows(self, sql, params=()):
        con = sqlite3.connect(self.db_path)
        try:
            con.row_factory = sqlite3.Row
            return [dict(row) for row in con.execute(sql, params)]
        finally:
            con.close()

    def test_fresh_run_creates_db_with_program_and_all_twelve_lines(self):
        self.assertFalse(self.db_path.exists())
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        self.assertTrue(self.db_path.exists())
        programs = self._rows("SELECT * FROM programs")
        self.assertEqual(len(programs), 1)
        self.assertEqual(programs[0]["program_id"], "curriculum")
        self.assertEqual(programs[0]["program_type"], "curriculum")

        lines = self._rows("SELECT * FROM requirement_lines ORDER BY id")
        self.assertEqual(len(lines), 12)
        self.assertEqual(len(SEED_LINES), 12)
        self.assertEqual({line["id"] for line in lines}, {line["id"] for line in SEED_LINES})

    def test_every_line_resolution_mechanism_matches_the_spec(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        lines = {row["id"]: row for row in self._rows("SELECT * FROM requirement_lines")}

        fys = lines["curriculum:first-year-seminar"]
        self.assertEqual(fys["resolution_kind"], "subject")
        self.assertEqual(fys["satisfying_subject"], "FYS")
        self.assertIsNone(fys["satisfying_attribute"])
        self.assertIsNone(fys["satisfying_courses"])

        humanities = lines["curriculum:humanities"]
        self.assertEqual(humanities["resolution_kind"], "attribute")
        self.assertEqual(humanities["satisfying_attribute"], "GBC")
        self.assertEqual(humanities["satisfying_value"], "GHUM")

        language = lines["curriculum:non-native-language"]
        self.assertEqual(language["satisfying_attribute"], "GBC")
        self.assertEqual(language["satisfying_value"], "GSL")
        self.assertEqual(language["min_count"], 2)

        for line in lines.values():
            if line["resolution_kind"] == "courses":
                self.assertIsInstance(json.loads(line["satisfying_courses"]), list)

    def test_second_run_is_idempotent_and_non_destructive(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        before = self._rows("SELECT * FROM requirement_lines ORDER BY id")

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        after = self._rows("SELECT * FROM requirement_lines ORDER BY id")

        self.assertEqual(before, after)
        self.assertEqual(len(after), 12)
        self.assertEqual(len(self._rows("SELECT * FROM programs")), 1)

    def test_second_run_does_not_overwrite_a_hand_edited_row(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        con = sqlite3.connect(self.db_path)
        try:
            con.execute(
                "UPDATE requirement_lines SET official_text = 'Hand-edited note' "
                "WHERE id = 'curriculum:humanities'"
            )
            con.commit()
        finally:
            con.close()

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        row = self._rows(
            "SELECT official_text FROM requirement_lines WHERE id = 'curriculum:humanities'"
        )[0]
        self.assertEqual(row["official_text"], "Hand-edited note")

    def test_creates_missing_parent_directory(self):
        nested_path = Path(self.directory.name) / "nested" / "subdir" / "requirements_test.db"
        self.assertFalse(nested_path.parent.exists())

        main(db_path=nested_path, schema_path=SCHEMA_PATH)

        self.assertTrue(nested_path.exists())
        con = sqlite3.connect(nested_path)
        try:
            con.row_factory = sqlite3.Row
            count = con.execute("SELECT COUNT(*) AS n FROM requirement_lines").fetchone()["n"]
        finally:
            con.close()
        self.assertEqual(count, 12)

    def test_self_heals_when_a_table_is_missing(self):
        # Simulate a stale/partially-created file: only `programs` exists,
        # `requirement_lines` is missing entirely.
        con = sqlite3.connect(self.db_path)
        try:
            con.execute(
                "CREATE TABLE programs (program_id TEXT PRIMARY KEY, program_type TEXT NOT NULL, "
                "title TEXT NOT NULL, source_url TEXT)"
            )
            con.commit()
        finally:
            con.close()

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        lines = self._rows("SELECT * FROM requirement_lines")
        self.assertEqual(len(lines), 12)
        self.assertEqual(len(self._rows("SELECT * FROM programs")), 1)


class RequirementLinesCheckConstraintTests(unittest.TestCase):
    """A malformed row (two resolution mechanisms set, or none) must fail
    loudly at the DB level -- SQLite IntegrityError, not a silent partial
    write."""

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db_path = Path(self.directory.name) / "requirements_test.db"
        self.conn = sqlite3.connect(self.db_path)
        self.addCleanup(self.conn.close)
        self.conn.executescript(SCHEMA_PATH.read_text())
        self.conn.execute(
            "INSERT INTO programs (program_id, program_type, title) VALUES ('curriculum', 'curriculum', 'x')"
        )

    def test_two_resolution_mechanisms_set_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, satisfying_subject)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'attribute', 'GBC', 'GHUM', 'FYS')"""
            )

    def test_no_resolution_mechanism_set_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'attribute')"""
            )

    def test_invalid_resolution_kind_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind, satisfying_courses)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'not-a-real-kind', '[]')"""
            )

    def test_zero_min_count_is_rejected(self):
        # A min_count=0 line would trivially evaluate `met` for everyone.
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, min_count)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'attribute', 'GBC', 'GHUM', 0)"""
            )


if __name__ == "__main__":
    unittest.main()
