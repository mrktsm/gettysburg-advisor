"""Regression test for a real bug report: a student who completed BIO 111,
BIO 112, and BIO 212 (Biology - BA) was told by the chatbot they still
needed "BIO 211 or BIO 213" -- but BIO 212 already satisfies that whole
either/or slot (the Major Progress panel correctly showed "BIO 212 or BIO
213: Completed"), so only BIO 211 (a separate, unrelated slot) is actually
missing. `missing_requirements_for_profile` is what feeds the chat model's
"Still needed toward graduation" note (server/llm/prompt.py:profile_note);
`_remaining_codes_for_line` used to flatten every slot-group into one pool
before subtracting completed courses, so an already-satisfied slot's unused
alternative (BIO 213 here) still looked like a genuinely missing course.

Builds a real requirements.db from the real schema + seed data (same
approach as test_finance_requirements.py), so this exercises the actual
authored biology-ba:core line, not a synthetic stand-in.
"""
import tempfile
import unittest
from pathlib import Path

from database.init_requirements_db import main as init_requirements_db
from server.services.degree_progress import missing_requirements_for_profile

REPO_ROOT = Path(__file__).resolve().parents[1]
CATALOG_DB = REPO_ROOT / "database" / "course_advising.db"
PROGRAMS_PATH = REPO_ROOT / "data" / "programs" / "programs.json"
LINKS_PATH = REPO_ROOT / "data" / "programs" / "program_requirement_links.json"


class MissingRequirementsSlotGroupTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.requirements_db = Path(self.directory.name) / "requirements_test.db"
        init_requirements_db(db_path=self.requirements_db)

    def missing_for_biology_ba(self, courses):
        profile = {
            "class_year": "Sophomore", "interests": [],
            "majors": [{"program": "Biology - BA", "status": "declared"}], "minors": [],
            "courses": courses,
        }
        result = missing_requirements_for_profile(
            profile, requirements_db_path=self.requirements_db, catalog_db_path=CATALOG_DB,
            programs_path=PROGRAMS_PATH, catalog_links_path=LINKS_PATH,
        )
        [major] = result["majors"]
        return {item["requirement_name"]: item for item in major["items"]}

    def test_completing_one_alternative_of_an_either_or_slot_clears_the_whole_slot(self):
        # BIO 111, BIO 112, BIO 212 completed; BIO 212 satisfies the "BIO 212 or
        # BIO 213" slot entirely -- BIO 213 must not still show up as needed.
        items = self.missing_for_biology_ba(courses=[
            {"course_id": "x1", "code": "BIO 111", "status": "completed"},
            {"course_id": "x2", "code": "BIO 112", "status": "completed"},
            {"course_id": "x3", "code": "BIO 212", "status": "completed"},
        ])
        core = items["Biology Core Courses"]
        self.assertEqual(core["remaining"], 1)
        self.assertEqual(core["example_courses"], ["BIO 211"])
        self.assertNotIn("BIO 213", core["example_courses"])

    def test_neither_alternative_taken_offers_both_as_candidates(self):
        items = self.missing_for_biology_ba(courses=[
            {"course_id": "x1", "code": "BIO 111", "status": "completed"},
            {"course_id": "x2", "code": "BIO 112", "status": "completed"},
            {"course_id": "x4", "code": "BIO 211", "status": "completed"},
        ])
        core = items["Biology Core Courses"]
        self.assertEqual(core["remaining"], 1)
        self.assertEqual(set(core["example_courses"]), {"BIO 212", "BIO 213"})

    def test_fully_met_line_is_left_out_entirely(self):
        items = self.missing_for_biology_ba(courses=[
            {"course_id": "x1", "code": "BIO 111", "status": "completed"},
            {"course_id": "x2", "code": "BIO 112", "status": "completed"},
            {"course_id": "x3", "code": "BIO 212", "status": "completed"},
            {"course_id": "x4", "code": "BIO 211", "status": "completed"},
        ])
        self.assertNotIn("Biology Core Courses", items)


if __name__ == "__main__":
    unittest.main()
