"""Contract checks for the saved-profile note appended to system instructions."""
import unittest

from server.llm.prompt import profile_note, system_instruction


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

    def test_no_note_for_a_profile_with_nothing_beyond_class_year(self):
        self.assertIsNone(profile_note(_profile()))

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
