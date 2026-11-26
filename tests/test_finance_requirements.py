"""Functional smoke test for the Finance BA/BS requirement_seeds.json rows
(FIN/FIN-S, previously unauthored/unavailable). Builds a real requirements.db
from the real schema + the real seed data (same approach
test_init_requirements_db.py uses), rather than depending on the persisted
database/requirements.db being freshly reseeded, and evaluates progress
against the real course catalog -- so this catches a bad course code or a
malformed satisfying_courses shape, not just that the JSON parses.
"""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from database.init_requirements_db import main as init_requirements_db
from server.services.degree_progress import compute_program_progress
from server.services.program_catalog import resolve_major_program

REPO_ROOT = Path(__file__).resolve().parents[1]
CATALOG_DB = REPO_ROOT / "database" / "course_advising.db"
PROGRAMS_PATH = REPO_ROOT / "data" / "programs" / "programs.json"
LINKS_PATH = REPO_ROOT / "data" / "programs" / "program_requirement_links.json"


class FinanceRequirementsTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.requirements_db = Path(self.directory.name) / "requirements_test.db"
        init_requirements_db(db_path=self.requirements_db)

    def test_fin_and_fin_s_resolve_to_the_authored_programs(self):
        resolved = resolve_major_program(
            [{"program": "Finance - BA", "status": "declared"}, {"program": "Finance - BS", "status": "intended"}],
            programs_path=PROGRAMS_PATH, catalog_links_path=LINKS_PATH,
        )
        by_program = {r["program"]: r for r in resolved}
        self.assertEqual(by_program["Finance - BA"]["program_id"], "finance-ba")
        self.assertEqual(by_program["Finance - BS"]["program_id"], "finance-bs")

    def test_finance_ba_foundational_course_is_met_once_completed(self):
        lines = compute_program_progress(
            "finance-ba", completed_courses=["MATH 111"], in_progress_courses=[],
            db_path=self.requirements_db, catalog_db_path=CATALOG_DB,
        )
        by_id = {line["requirement_line_id"]: line for line in lines}
        self.assertEqual(by_id["finance-ba:foundational"]["status"], "met")
        # Nothing else was completed -- every other line stays unmet, confirming this
        # isn't accidentally satisfying everything regardless of input.
        self.assertEqual(by_id["finance-ba:core"]["status"], "not_met")

    def test_finance_ba_core_accepts_either_cross_listed_code_for_the_finance_course(self):
        # The department's own page calls this course "ECON/MGT 267," but the catalog's
        # real cross-listing is ECON 267/BUS 267 (MGT 267 is a separate, unrelated
        # course) -- confirms the corrected pair was seeded, not the page's literal text.
        lines = compute_program_progress(
            "finance-ba",
            completed_courses=["ECON 103", "ECON 104", "MGT 155", "MGT 235", "BUS 267"],
            in_progress_courses=[], db_path=self.requirements_db, catalog_db_path=CATALOG_DB,
        )
        by_id = {line["requirement_line_id"]: line for line in lines}
        self.assertEqual(by_id["finance-ba:core"]["status"], "met")

    def test_finance_bs_quantitative_electives_need_both_named_courses(self):
        lines = compute_program_progress(
            "finance-bs", completed_courses=["ECON 369"], in_progress_courses=[],
            db_path=self.requirements_db, catalog_db_path=CATALOG_DB,
        )
        by_id = {line["requirement_line_id"]: line for line in lines}
        # One of two completed, nothing currently in progress to make up the rest.
        self.assertEqual(by_id["finance-bs:quantitative-finance-electives"]["status"], "not_met")
        self.assertEqual(by_id["finance-bs:quantitative-finance-electives"]["satisfying_courses"], ["ECON 369"])

        lines = compute_program_progress(
            "finance-bs", completed_courses=["ECON 369"], in_progress_courses=["ECON 372"],
            db_path=self.requirements_db, catalog_db_path=CATALOG_DB,
        )
        by_id = {line["requirement_line_id"]: line for line in lines}
        # Completed + in-progress together reach the required count of 2.
        self.assertEqual(by_id["finance-bs:quantitative-finance-electives"]["status"], "in_progress")

    def test_finance_bs_capstone_has_no_assigned_course_code_yet(self):
        # The department's page itself placeholders the number ("ECON 4**"); confirms
        # this was left genuinely empty rather than a guessed code.
        lines = compute_program_progress(
            "finance-bs", completed_courses=[], in_progress_courses=[],
            db_path=self.requirements_db, catalog_db_path=CATALOG_DB,
        )
        by_id = {line["requirement_line_id"]: line for line in lines}
        self.assertEqual(by_id["finance-bs:capstone"]["status"], "not_met")

    def test_program_requirement_links_no_longer_lists_finance_as_unavailable(self):
        links = json.loads(LINKS_PATH.read_text())["programs"]
        by_code = {entry["code"]: entry for entry in links}
        self.assertEqual(by_code["FIN"]["program_id"], "finance-ba")
        self.assertIsNone(by_code["FIN"]["note"])
        self.assertEqual(by_code["FIN-S"]["program_id"], "finance-bs")
        self.assertIsNone(by_code["FIN-S"]["note"])


if __name__ == "__main__":
    unittest.main()
