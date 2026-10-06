"""Contract checks using an isolated database and the real schema."""
from pathlib import Path
import sqlite3
import tempfile
import unittest

from backend.course_lookup import get_course_details


class CourseDatabaseFixture:
    """Shared setup without test methods, avoiding duplicate collection."""
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db = Path(self.directory.name) / "test.db"
        with sqlite3.connect(self.db) as con:
            con.executescript((Path(__file__).resolve().parents[1] / "database/schema.sql").read_text())
            con.executescript("""
                INSERT INTO subjects VALUES ('CS', 'Computer Science');
                INSERT INTO terms VALUES ('fall', 'Fall', 'UGRD'), ('spring', 'Spring', 'UGRD'), ('empty', 'Empty', 'UGRD');
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('001', 'CS 1', 'CS', '1', 'Example'), ('001', 'CS 2', 'CS', '2', 'Other listing');
                INSERT INTO sections (term, class_number, course_id, course_code, section)
                VALUES ('fall', 1, '001', 'CS 1', 'A'), ('fall', 2, '001', 'CS 1', 'B'),
                       ('spring', 1, '001', 'CS 1', 'A'), ('fall', 3, '001', 'CS 2', 'A');
                INSERT INTO section_instructors (term, class_number, instructor_name)
                VALUES ('fall', 1, 'Instructor A'), ('fall', 1, 'Instructor B');
                INSERT INTO section_meetings (id, term, class_number) VALUES (1, 'fall', 1), (2, 'fall', 1);
                INSERT INTO meeting_days VALUES (1, 'Wed'), (1, 'Mon');
            """)


class CourseLookupTests(CourseDatabaseFixture, unittest.TestCase):
    def lookup(self, **changes):
        args = dict(code='CS 1', term='fall', db_path=self.db)
        args.update(changes)
        return get_course_details(**args)

    def test_listing_term_and_children(self):
        result = self.lookup()
        self.assertEqual(result['status'], 'ok')
        self.assertEqual([s['class_number'] for s in result['matches'][0]['sections']], [1, 2])
        section = result['matches'][0]['sections'][0]
        self.assertEqual(len(section['instructors']), 2)
        self.assertEqual(len(section['meetings']), 2)
        self.assertEqual(section['meetings'][0]['days'], ['Mon', 'Wed'])
        self.assertIsNone(result['matches'][0]['prerequisites'])

    def test_missing_results(self):
        for changes, status in [({'code': 'absent'}, 'course_not_found'),
                                ({'term': 'absent'}, 'term_not_found'),
                                ({'term': 'empty'}, 'no_sections')]:
            with self.subTest(status=status):
                self.assertEqual(self.lookup(**changes)['status'], status)

    def test_invalid_and_sql_like_input(self):
        with self.assertRaises(ValueError):
            self.lookup(term=' ')
        self.assertEqual(self.lookup(code="' OR 1=1 --")['status'], 'course_not_found')

    def test_missing_database_is_not_created(self):
        missing = self.db.parent / 'missing.db'
        with self.assertRaises(sqlite3.OperationalError):
            self.lookup(db_path=missing)
        self.assertFalse(missing.exists())

    def test_duplicate_code_keeps_listing_data_separate(self):
        with sqlite3.connect(self.db) as con:
            con.executescript("""
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('002', 'CS 1', 'CS', '1', 'Honors'),
                       ('003', 'CS 1', 'CS', '1', 'Not offered');
                INSERT INTO course_prerequisites (course_id, code, enforced_text)
                VALUES ('002', 'CS 1', 'Permission required');
                INSERT INTO sections (term, class_number, course_id, course_code, section)
                VALUES ('fall', 4, '002', 'CS 1', 'H');
            """)
        matches = self.lookup(code='  cs   1  ')['matches']
        self.assertEqual([m['course']['course_id'] for m in matches], ['001', '002', '003'])
        self.assertEqual([[s['class_number'] for s in m['sections']] for m in matches], [[1, 2], [4], []])
        self.assertIsNone(matches[0]['prerequisites'])
        self.assertEqual(matches[1]['prerequisites']['enforced_text'], 'Permission required')
        self.assertEqual(matches[2]['status'], 'no_sections')
        self.assertEqual(self.lookup(code='CS')['matches'], [])
