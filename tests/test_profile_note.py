"""Contract checks for the saved-profile note appended to system instructions."""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from server.llm.prompt import _requirements_note, profile_note, system_instruction

REPO_ROOT = Path(__file__).resolve().parents[1]


def _profile(**overrides):
    base = {
        "class_year": "Sophomore",
        "majors": [],
        "minors": [],
        "interests": [],
        "courses": [],
    }
    base.update(overrides)
    return base


class ProfileNoteTests(unittest.TestCase):
    def test_no_note_without_a_profile(self):
        self.assertIsNone(profile_note(None))

    def test_still_notes_a_profile_with_nothing_beyond_class_year(self):
        # Every field is optional now, so class year can be the only thing a profile
        # has -- it must still reach the model rather than being silently dropped.
        note = profile_note(_profile())
        self.assertIn("Class year: Sophomore.", note)

    def test_no_note_for_a_profile_with_nothing_at_all(self):
        self.assertIsNone(profile_note(_profile(class_year=None)))

    def test_includes_majors_minors_and_interests(self):
        note = profile_note(_profile(
            majors=[{"program": "Computer Science", "status": "declared"}],
            minors=[{"program": "Data Science", "status": "intended"}],
            interests=["Art"],
        ))
        self.assertIn("Computer Science (declared)", note)
        self.assertIn("Data Science (intended)", note)
        self.assertIn("Art", note)

    def test_splits_completed_and_current_courses(self):
        note = profile_note(_profile(courses=[
            {"course_id": "1", "code": "CS 111", "status": "completed"},
            {"course_id": "2", "code": "CS 216", "status": "current"},
        ]))
        self.assertIn("Already completed: CS 111.", note)
        self.assertIn("Currently taking: CS 216.", note)

    def test_system_instruction_includes_the_note_when_given_a_profile(self):
        text = system_instruction("test.db", profile=_profile(
            courses=[{"course_id": "1", "code": "CS 111", "status": "completed"}],
        ))
        self.assertIn("Already completed: CS 111.", text)

    def test_system_instruction_omits_the_note_without_a_profile(self):
        text = system_instruction("test.db", profile=None)
        self.assertNotIn("The student's saved profile:", text)

    def test_never_suggest_already_taken_courses_is_in_the_base_instructions(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        self.assertIn("currently in progress", SYSTEM_INSTRUCTION)

    def test_prioritization_and_prerequisite_gating_rules_are_in_the_base_instructions(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        self.assertIn("needed toward graduation", SYSTEM_INSTRUCTION)
        self.assertIn("permission of the", SYSTEM_INSTRUCTION)
        self.assertIn("genuinely empty or says none", SYSTEM_INSTRUCTION)


class RequirementsNoteTests(unittest.TestCase):
    def test_none_missing_has_no_note(self):
        self.assertIsNone(_requirements_note(None))

    def test_nothing_missing_anywhere_has_no_note(self):
        self.assertIsNone(_requirements_note({"curriculum": [], "majors": [], "minors": []}))

    def test_formats_curriculum_majors_and_minors_with_examples(self):
        note = _requirements_note({
            "curriculum": [{"requirement_name": "Humanities", "status": "not_met", "remaining": 1, "example_courses": ["ARTH 101"]}],
            "majors": [{"program": "Computer Science - BS", "items": [
                {"requirement_name": "Core", "status": "not_met", "remaining": 2, "example_courses": ["CS 350", "CS 450"]},
            ]}],
            "minors": [{"program": "Data Science", "items": [
                {"requirement_name": "Electives", "status": "in_progress", "remaining": 0, "example_courses": []},
            ]}],
        })
        self.assertIn("Gettysburg Curriculum: Humanities (1 more) — e.g. ARTH 101", note)
        self.assertIn("Computer Science - BS major: Core (2 more) — e.g. CS 350, CS 450", note)
        self.assertIn("Data Science minor: Electives (in progress)", note)

    def test_an_item_with_no_examples_still_shows_up(self):
        note = _requirements_note({"curriculum": [
            {"requirement_name": "Seminar", "status": "not_met", "remaining": 1, "example_courses": []},
        ], "majors": [], "minors": []})
        self.assertIn("Gettysburg Curriculum: Seminar (1 more)", note)
        self.assertNotIn("e.g.", note)


class ProfileNoteWithMissingRequirementsTests(unittest.TestCase):
    def test_a_profile_with_nothing_else_but_missing_requirements_is_not_none(self):
        # Class year alone usually yields no note (test_no_note_for_a_profile_
        # with_nothing_beyond_class_year above) -- but a fresh profile still
        # has every curriculum line to fill, which is worth surfacing.
        missing = {"curriculum": [
            {"requirement_name": "First-Year Seminar", "status": "not_met", "remaining": 1, "example_courses": ["FYS 101"]},
        ], "majors": [], "minors": []}
        note = profile_note(_profile(), missing)
        self.assertIsNotNone(note)
        self.assertIn("Still needed toward graduation", note)
        self.assertIn("FYS 101", note)

    def test_no_missing_requirements_is_the_same_as_omitting_it(self):
        note = profile_note(_profile(interests=["Art"]), missing={"curriculum": [], "majors": [], "minors": []})
        self.assertNotIn("Still needed", note)


class SystemInstructionRequirementsIntegrationTests(unittest.TestCase):
    """Wires a tiny real requirements.db + catalog db through
    `system_instruction`'s own `requirements_db_path` plumbing -- not just
    `_requirements_note`'s formatting in isolation.
    """
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.requirements_db = Path(self.directory.name) / "requirements_test.db"
        with sqlite3.connect(self.requirements_db) as con:
            con.executescript((REPO_ROOT / "database/requirements_schema.sql").read_text())
            con.execute(
                "INSERT INTO programs (program_id, program_type, title, source_url) "
                "VALUES ('curriculum', 'curriculum', 'Gettysburg Curriculum', NULL)"
            )
            con.execute(
                "INSERT INTO requirement_lines "
                "(id, program_id, requirement_name, resolution_kind, satisfying_subject, min_count) "
                "VALUES ('curriculum:fys', 'curriculum', 'First-Year Seminar', 'subject', 'FYS', 1)"
            )
        self.catalog_db = Path(self.directory.name) / "catalog_test.db"
        with sqlite3.connect(self.catalog_db) as con:
            con.executescript((REPO_ROOT / "database/schema.sql").read_text())
            con.executescript("""
                INSERT INTO subjects VALUES ('FYS', 'First Year Seminars');
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('010', 'FYS 101', 'FYS', '101', 'First-Year Seminar: Example');
            """)

    def test_a_not_met_requirement_reaches_the_system_instruction(self):
        text = system_instruction(self.catalog_db, profile=_profile(), requirements_db_path=self.requirements_db)
        self.assertIn("Still needed toward graduation", text)
        self.assertIn("First-Year Seminar", text)
        self.assertIn("FYS 101", text)

    def test_without_requirements_db_path_the_section_is_simply_omitted(self):
        text = system_instruction(self.catalog_db, profile=_profile())
        self.assertNotIn("toward graduation (prioritize a course", text)

    def test_a_requirements_db_error_does_not_break_the_rest_of_the_instructions(self):
        missing_db = Path(self.directory.name) / "absent.db"
        text = system_instruction(self.catalog_db, profile=_profile(interests=["Art"]), requirements_db_path=missing_db)
        self.assertNotIn("toward graduation (prioritize a course", text)
        self.assertIn("Interests: Art.", text)
