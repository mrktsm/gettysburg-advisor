"""Contract checks for server/stores/requirement_store.py against the real
requirements.db and course_advising.db schemas, using fixture data --
including one resolution_kind='courses' row, which no real v1 data uses but
which the store/schema must still support correctly.
"""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from server.stores.requirement_store import (
    list_requirement_lines,
    resolve_attribute_courses,
    resolve_same_subject_courses,
    resolve_subject_courses,
    resolve_subject_range_courses,
)

REPO_ROOT = Path(__file__).resolve().parents[1]


class RequirementStoreFixture:
    """Shared setup: a real requirements.db (schema + fixture rows) and a
    real course_advising.db (schema + fixture catalog data), each in its
    own temp file.
    """
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)

        self.requirements_db = Path(self.directory.name) / "requirements_test.db"
        with sqlite3.connect(self.requirements_db) as con:
            con.executescript((REPO_ROOT / "database/requirements_schema.sql").read_text())
            con.execute(
                "INSERT INTO programs (program_id, program_type, title, source_url) "
                "VALUES ('curriculum', 'curriculum', 'Gettysburg Curriculum', 'https://example.edu/checksheet')"
            )
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, min_count)
                   VALUES ('curriculum:humanities', 'curriculum', 'Humanities', 'attribute', 'GBC', 'GHUM', 1)"""
            )
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_subject, min_count)
                   VALUES ('curriculum:first-year-seminar', 'curriculum', 'First-Year Seminar', 'subject', 'FYS', 1)"""
            )
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_courses, min_count)
                   VALUES ('curriculum:synthetic-course-list', 'curriculum', 'Synthetic Course List', 'courses', ?, 1)""",
                (json.dumps(["CS 101", "CS 102"]),),
            )
            # A second program, to confirm list_requirement_lines filters by program_id.
            con.execute(
                "INSERT INTO programs (program_id, program_type, title, source_url) "
                "VALUES ('other-program', 'minor', 'Other Program', NULL)"
            )
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, min_count)
                   VALUES ('other-program:line', 'other-program', 'Other Line', 'attribute', 'GBC', 'GHUM', 1)"""
            )

        self.catalog_db = Path(self.directory.name) / "catalog_test.db"
        with sqlite3.connect(self.catalog_db) as con:
            con.executescript((REPO_ROOT / "database/schema.sql").read_text())
            con.executescript("""
                INSERT INTO subjects VALUES ('ARTH', 'Art History'), ('FYS', 'First Year Seminars'),
                                             ('FYS-W', 'First Year Writing'), ('CS', 'Computer Science'),
                                             ('ENG', 'English');
                INSERT INTO attribute_values (attribute, attribute_descr, value, value_descr)
                VALUES ('GBC', 'Gettysburg Curriculum', 'GHUM', 'MI-Humanities');
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('001', 'ARTH 101', 'ARTH', '101', 'Art History I'),
                       ('002', 'ARTH 322', 'ARTH', '322', 'Methods'),
                       ('003', 'ARTH 322', 'ARTH', '322', 'Methods (cross-listed)'),
                       ('010', 'FYS 101', 'FYS', '101', 'First-Year Seminar: Example'),
                       ('011', 'FYS-W 101', 'FYS-W', '101', 'First-Year Writing Seminar'),
                       ('099', 'ARTH 999', 'ARTH', '999', 'Study Away Placeholder'),
                       ('098', 'FYS 999', 'FYS', '999', 'Study Away Placeholder'),
                       ('030', 'ENG 101', 'ENG', '101', 'Introduction to Literature'),
                       ('031', 'ENG 211', 'ENG', '211-BH', 'British Literature'),
                       ('032', 'ENG 289', 'ENG', '289', 'Topics Seminar'),
                       ('033', 'ENG 310', 'ENG', '310', 'Advanced Seminar'),
                       ('034', 'ENG 999', 'ENG', '250', 'Study Away Placeholder');
                UPDATE courses SET administrative = 1 WHERE code IN ('ARTH 999', 'FYS 999', 'ENG 999');
                INSERT INTO course_attributes (course_id, code, attribute, value)
                VALUES ('001', 'ARTH 101', 'GBC', 'GHUM'),
                       ('002', 'ARTH 322', 'GBC', 'GHUM'),
                       ('003', 'ARTH 322', 'GBC', 'GHUM'),
                       ('099', 'ARTH 999', 'GBC', 'GHUM');
            """)


class ListRequirementLinesTests(RequirementStoreFixture, unittest.TestCase):
    def test_returns_only_the_requested_program_ordered_by_id(self):
        lines = list_requirement_lines("curriculum", self.requirements_db)
        self.assertEqual(
            [line["id"] for line in lines],
            [
                "curriculum:first-year-seminar",
                "curriculum:humanities",
                "curriculum:synthetic-course-list",
            ],
        )

    def test_satisfying_courses_json_is_parsed_into_a_list(self):
        lines = {line["id"]: line for line in list_requirement_lines("curriculum", self.requirements_db)}
        courses_line = lines["curriculum:synthetic-course-list"]
        self.assertEqual(courses_line["satisfying_courses"], ["CS 101", "CS 102"])
        self.assertEqual(courses_line["resolution_kind"], "courses")

    def test_non_courses_rows_have_no_satisfying_courses(self):
        lines = {line["id"]: line for line in list_requirement_lines("curriculum", self.requirements_db)}
        self.assertIsNone(lines["curriculum:humanities"]["satisfying_courses"])
        self.assertEqual(lines["curriculum:humanities"]["satisfying_attribute"], "GBC")
        self.assertEqual(lines["curriculum:humanities"]["satisfying_value"], "GHUM")

    def test_other_program_not_included(self):
        lines = list_requirement_lines("curriculum", self.requirements_db)
        self.assertNotIn("other-program:line", [line["id"] for line in lines])

    def test_unknown_program_returns_empty_list(self):
        self.assertEqual(list_requirement_lines("does-not-exist", self.requirements_db), [])


class ResolveAttributeCoursesTests(RequirementStoreFixture, unittest.TestCase):
    def test_returns_distinct_sorted_codes_for_the_tag(self):
        codes = resolve_attribute_courses("GBC", "GHUM", self.catalog_db)
        self.assertEqual(codes, ["ARTH 101", "ARTH 322"])

    def test_no_matching_courses_returns_empty_list(self):
        self.assertEqual(resolve_attribute_courses("GBC", "GSS", self.catalog_db), [])

    def test_administrative_placeholder_course_is_excluded(self):
        # ARTH 999 carries the tag too, but is an administrative placeholder
        # (e.g. study away) -- must not be returned as a real satisfying course.
        codes = resolve_attribute_courses("GBC", "GHUM", self.catalog_db)
        self.assertNotIn("ARTH 999", codes)


class ResolveSubjectCoursesTests(RequirementStoreFixture, unittest.TestCase):
    def test_matches_exact_subject_only(self):
        # FYS must not also match FYS-W -- they're distinct subject codes.
        codes = resolve_subject_courses("FYS", self.catalog_db)
        self.assertEqual(codes, ["FYS 101"])

    def test_distinct_subject_not_pulled_in(self):
        codes = resolve_subject_courses("FYS-W", self.catalog_db)
        self.assertEqual(codes, ["FYS-W 101"])

    def test_no_matching_subject_returns_empty_list(self):
        self.assertEqual(resolve_subject_courses("ZZZ", self.catalog_db), [])

    def test_administrative_placeholder_course_is_excluded(self):
        # FYS 999 is an administrative placeholder under the FYS subject --
        # must not be returned as a real satisfying course.
        codes = resolve_subject_courses("FYS", self.catalog_db)
        self.assertNotIn("FYS 999", codes)


class ResolveSubjectRangeCoursesTests(RequirementStoreFixture, unittest.TestCase):
    def test_in_range_courses_are_returned_sorted(self):
        # ENG 101 (below range) and ENG 310 (above range) excluded;
        # ENG 211 (suffixed '211-BH') and ENG 289 (exact upper bound) included.
        codes = resolve_subject_range_courses("ENG", 210, 289, self.catalog_db)
        self.assertEqual(codes, ["ENG 211", "ENG 289"])

    def test_suffixed_catalog_number_inside_range_is_included(self):
        # catalog_number '211-BH' -> CAST(... AS INTEGER) = 211, within [210, 289].
        codes = resolve_subject_range_courses("ENG", 210, 289, self.catalog_db)
        self.assertIn("ENG 211", codes)

    def test_catalog_number_outside_range_is_excluded(self):
        codes = resolve_subject_range_courses("ENG", 210, 289, self.catalog_db)
        self.assertNotIn("ENG 101", codes)
        self.assertNotIn("ENG 310", codes)

    def test_administrative_placeholder_course_is_excluded(self):
        # ENG 999's catalog_number ('250') is within range, but it's an
        # administrative placeholder -- must not be returned.
        codes = resolve_subject_range_courses("ENG", 210, 289, self.catalog_db)
        self.assertNotIn("ENG 999", codes)

    def test_no_matching_courses_returns_empty_list(self):
        self.assertEqual(resolve_subject_range_courses("ENG", 400, 499, self.catalog_db), [])

    def test_distinct_subject_not_pulled_in(self):
        self.assertEqual(resolve_subject_range_courses("ARTH", 210, 289, self.catalog_db), [])


class ResolveSameSubjectCoursesTests(RequirementStoreFixture, unittest.TestCase):
    """spec-4-8: returns the flat union pool across every named subject --
    the "min_count from the same one subject" constraint is an evaluator
    concern (tests/test_degree_progress.py), not this resolver's job."""

    def test_returns_the_union_of_every_named_subject_sorted(self):
        codes = resolve_same_subject_courses(["ARTH", "ENG"], self.catalog_db)
        self.assertEqual(codes, ["ARTH 101", "ARTH 322", "ENG 101", "ENG 211", "ENG 289", "ENG 310"])

    def test_single_subject_behaves_like_resolve_subject_courses(self):
        self.assertEqual(resolve_same_subject_courses(["FYS"], self.catalog_db), ["FYS 101"])

    def test_administrative_placeholder_course_is_excluded(self):
        self.assertNotIn("ARTH 999", resolve_same_subject_courses(["ARTH", "ENG"], self.catalog_db))

    def test_distinct_subject_not_included(self):
        # 'FYS-W' is a real, distinct subject in the fixture catalog --
        # confirms the query doesn't accidentally prefix-match 'FYS'.
        self.assertNotIn("FYS-W 101", resolve_same_subject_courses(["FYS"], self.catalog_db))

    def test_no_matching_subjects_returns_empty_list(self):
        self.assertEqual(resolve_same_subject_courses(["ZZZ"], self.catalog_db), [])


if __name__ == "__main__":
    unittest.main()
