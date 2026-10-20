"""Verify full-catalog extraction with ambiguous codes and incomplete records."""
import hashlib
from collections import Counter
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from prepare_course_knowledge import extract_courses


class CourseKnowledgeTests(unittest.TestCase):
    def test_identity_skips_and_reproducibility(self):
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / "catalog.db"
            with sqlite3.connect(database) as connection:
                connection.execute("CREATE TABLE courses (course_id TEXT, code TEXT, "
                                   "subject TEXT, title TEXT, description TEXT, administrative INTEGER)")
                connection.executemany("INSERT INTO courses VALUES (?,?,?,?,?,?)", [
                    ("1", "MATH 111", "MATH", "Calculus", "Limits and derivatives", 0),
                    ("2", "MATH 111", "MATH", "Honors", "Honors calculus", 0),
                    ("1", "CS 111", "CS", "Cross-listing", "Limits and derivatives", 0),
                    ("3", "CS 900", "CS", "Placeholder", "Administrative", 1),
                    ("4", "CS 901", "CS", "Missing", None, 0),
                    ("5", "CS 902", "CS", "Blank", "  ", 0),
                ])
            before = database.read_bytes()
            records, report = extract_courses(database)
            self.assertEqual((records, report), extract_courses(database))
            self.assertEqual(database.read_bytes(), before)
            self.assertEqual(len(records), 3)
            self.assertEqual(len({r["id"] for r in records}), 3)
            self.assertEqual(report["duplicate_codes"], {"MATH 111": 2})
            self.assertEqual(report["total_listings"], 6)
            self.assertEqual(dict(Counter(item["reason"] for item in report["skipped_listings"])), {
                "administrative_placeholder": 1, "missing_description": 2})
            for r in records:
                self.assertEqual(r["metadata"]["content_hash"],
                                 hashlib.sha256(r["text"].encode()).hexdigest())
                self.assertNotIn("sections", r["metadata"])

    def test_missing_database_is_not_created(self):
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / "missing.db"
            with self.assertRaises(sqlite3.OperationalError):
                extract_courses(database)
            self.assertFalse(database.exists())


if __name__ == "__main__":
    unittest.main()
