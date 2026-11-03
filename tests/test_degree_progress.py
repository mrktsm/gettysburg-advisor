"""Covers the I/O & Edge-Case Matrix for Story 3.1: the pure
server/rules/degree_progress.evaluate_requirement_line, and the
orchestrating server/services/degree_progress.compute_program_progress
(including its within-program claim-and-remove dedupe) against a real,
fixture-seeded requirements.db + course_advising.db pair.

Also covers Story 3.2's `get_progress_for_session`'s three envelope cases
against a real, fixture-seeded user_data.db alongside that same
requirements.db/course_advising.db pair.
"""
import sqlite3
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import json

from server.rules.degree_progress import evaluate_requirement_line
from server.services.degree_progress import (
    _resolve_satisfying_codes,
    compute_program_progress,
    get_major_progress_for_session,
    get_minor_progress_for_session,
    get_progress_for_session,
)
from server.stores import requirement_store, session_store

REPO_ROOT = Path(__file__).resolve().parents[1]


def _now():
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# Pure evaluate_requirement_line tests -- no database at all (AD-8).
# ---------------------------------------------------------------------------

def _line(resolution_kind="attribute", min_count=1, **overrides):
    base = {
        "id": "curriculum:humanities",
        "requirement_name": "Humanities",
        "resolution_kind": resolution_kind,
        "min_count": min_count,
    }
    base.update(overrides)
    return base


class EvaluateRequirementLineTests(unittest.TestCase):
    def test_tag_resolved_line_met_by_a_completed_course(self):
        result = evaluate_requirement_line(
            _line(), resolved_satisfying_codes=["ARTH 101", "ARTH 322"],
            completed_courses=["ARTH 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(result["satisfying_courses"], ["ARTH 101"])
        self.assertEqual(result["requirement_line_id"], "curriculum:humanities")
        self.assertIsNone(result["term"])

    def test_tag_resolved_line_nothing_taken_yet(self):
        result = evaluate_requirement_line(
            _line(), resolved_satisfying_codes=["ARTH 101"],
            completed_courses=[], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(result["satisfying_courses"], [])

    def test_tag_resolved_line_satisfied_only_by_in_progress_course(self):
        result = evaluate_requirement_line(
            _line(), resolved_satisfying_codes=["ARTH 101"],
            completed_courses=[], in_progress_courses=["ARTH 101"],
        )
        self.assertEqual(result["status"], "in_progress")
        self.assertEqual(result["satisfying_courses"], ["ARTH 101"])
        self.assertIsNone(result["term"])

    def test_explicit_course_list_line_met_by_a_completed_course(self):
        # resolution_kind='courses' -- synthetic only, no real v1 row uses it,
        # but the evaluator treats its resolved codes no differently.
        result = evaluate_requirement_line(
            _line(resolution_kind="courses"), resolved_satisfying_codes=["CS 101", "CS 102"],
            completed_courses=["CS 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(result["satisfying_courses"], ["CS 101"])

    def test_subject_resolved_line_met(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="subject", requirement_name="First-Year Seminar"),
            resolved_satisfying_codes=["FYS 101", "FYS 102"],
            completed_courses=["FYS 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(result["satisfying_courses"], ["FYS 101"])

    def test_subject_resolved_line_not_met_when_nothing_matches(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="subject", requirement_name="First-Year Seminar"),
            resolved_satisfying_codes=["FYS 101"],
            completed_courses=["FYS-W 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")

    def test_min_count_two_with_one_completed_and_nothing_else_is_not_met(self):
        result = evaluate_requirement_line(
            _line(min_count=2), resolved_satisfying_codes=["LANG 101", "LANG 102"],
            completed_courses=["LANG 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertNotEqual(result["status"], "met")

    def test_min_count_two_with_one_completed_and_one_in_progress_is_in_progress(self):
        result = evaluate_requirement_line(
            _line(min_count=2), resolved_satisfying_codes=["LANG 101", "LANG 102"],
            completed_courses=["LANG 101"], in_progress_courses=["LANG 102"],
        )
        self.assertEqual(result["status"], "in_progress")
        self.assertNotEqual(result["status"], "met")
        self.assertEqual(result["satisfying_courses"], ["LANG 101", "LANG 102"])

    def test_min_count_two_with_two_completed_is_met(self):
        result = evaluate_requirement_line(
            _line(min_count=2), resolved_satisfying_codes=["LANG 101", "LANG 102"],
            completed_courses=["LANG 101", "LANG 102"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")

    def test_duplicate_completed_code_is_not_double_counted(self):
        # profile_courses allows two different course_id rows to share one
        # bare code for the same profile -- that must not look like two
        # distinct completed courses toward min_count.
        result = evaluate_requirement_line(
            _line(min_count=2), resolved_satisfying_codes=["LANG 101", "LANG 102"],
            completed_courses=["LANG 101", "LANG 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(result["satisfying_courses"], ["LANG 101"])

    def test_duplicate_in_progress_code_is_not_double_counted(self):
        result = evaluate_requirement_line(
            _line(min_count=2), resolved_satisfying_codes=["LANG 101", "LANG 102"],
            completed_courses=[], in_progress_courses=["LANG 101", "LANG 101"],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(result["satisfying_courses"], ["LANG 101"])

    def test_same_code_completed_and_in_progress_is_not_double_counted(self):
        # Two different course_id rows can share one bare code under
        # different statuses -- that single real course counts once, as
        # completed (the stronger status), not as one completed plus one
        # separate in-progress match.
        result = evaluate_requirement_line(
            _line(min_count=2), resolved_satisfying_codes=["LANG 101", "LANG 102"],
            completed_courses=["LANG 101"], in_progress_courses=["LANG 101"],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(result["satisfying_courses"], ["LANG 101"])

    def test_surplus_matches_beyond_min_count_are_not_all_claimed(self):
        # Two completed matches but only one is required -- only one should
        # be named, so the other stays available for compute_program_progress's
        # dedupe to hand to a later line if it also matches.
        result = evaluate_requirement_line(
            _line(min_count=1), resolved_satisfying_codes=["ARTH 101", "ARTH 322"],
            completed_courses=["ARTH 101", "ARTH 322"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(len(result["satisfying_courses"]), 1)


# ---------------------------------------------------------------------------
# compute_program_progress tests -- real fixture-seeded databases, exercising
# the store + resolvers + dedupe end to end.
# ---------------------------------------------------------------------------

class DegreeProgressServiceFixture:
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
            # Two tag-resolved lines (processed in this id order: humanities
            # before social-science) sharing a double-tagged course, a
            # subject-resolved line, and a min_count=2 tag-resolved line.
            con.executescript("""
                INSERT INTO requirement_lines
                    (id, program_id, requirement_name, resolution_kind,
                     satisfying_attribute, satisfying_value, min_count)
                VALUES
                    ('curriculum:humanities', 'curriculum', 'Humanities', 'attribute', 'GBC', 'GHUM', 1),
                    ('curriculum:social-science', 'curriculum', 'Social Science', 'attribute', 'GBC', 'GSS', 1),
                    ('curriculum:non-native-language', 'curriculum', 'Non-Native Language', 'attribute', 'GBC', 'GSL', 2);
                INSERT INTO requirement_lines
                    (id, program_id, requirement_name, resolution_kind, satisfying_subject, min_count)
                VALUES
                    ('curriculum:first-year-seminar', 'curriculum', 'First-Year Seminar', 'subject', 'FYS', 1);
            """)

        self.catalog_db = Path(self.directory.name) / "catalog_test.db"
        with sqlite3.connect(self.catalog_db) as con:
            con.executescript((REPO_ROOT / "database/schema.sql").read_text())
            con.executescript("""
                INSERT INTO subjects VALUES ('IDS', 'Interdisciplinary Studies'), ('FYS', 'First Year Seminars'),
                                             ('LANG', 'Language');
                INSERT INTO attribute_values (attribute, attribute_descr, value, value_descr)
                VALUES ('GBC', 'Gettysburg Curriculum', 'GHUM', 'MI-Humanities'),
                       ('GBC', 'Gettysburg Curriculum', 'GSS', 'MI-Social Science'),
                       ('GBC', 'Gettysburg Curriculum', 'GSL', 'Second Language');
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('001', 'IDS 250', 'IDS', '250', 'Double-tagged interdisciplinary course'),
                       ('010', 'FYS 101', 'FYS', '101', 'First-Year Seminar: Example'),
                       ('020', 'LANG 101', 'LANG', '101', 'Beginning Language I'),
                       ('021', 'LANG 102', 'LANG', '102', 'Beginning Language II');
                INSERT INTO course_attributes (course_id, code, attribute, value)
                VALUES ('001', 'IDS 250', 'GBC', 'GHUM'),
                       ('001', 'IDS 250', 'GBC', 'GSS'),
                       ('020', 'LANG 101', 'GBC', 'GSL'),
                       ('021', 'LANG 102', 'GBC', 'GSL');
            """)


class ComputeProgramProgressTests(DegreeProgressServiceFixture, unittest.TestCase):
    def compute(self, completed=(), in_progress=()):
        return compute_program_progress(
            "curriculum", list(completed), list(in_progress),
            self.requirements_db, self.catalog_db,
        )

    def by_id(self, results):
        return {r["requirement_line_id"]: r for r in results}

    def test_humanities_met_by_tagged_completed_course(self):
        results = self.by_id(self.compute(completed=["IDS 250"]))
        self.assertEqual(results["curriculum:humanities"]["status"], "met")
        self.assertEqual(results["curriculum:humanities"]["satisfying_courses"], ["IDS 250"])

    def test_first_year_seminar_not_met_without_an_fys_course(self):
        results = self.by_id(self.compute(completed=["IDS 250"]))
        self.assertEqual(results["curriculum:first-year-seminar"]["status"], "not_met")

    def test_double_tagged_course_only_counts_once_across_lines(self):
        # IDS 250 carries both GHUM and GSS -- humanities (id-ordered first)
        # claims it, social-science (processed after) must not also count it.
        results = self.by_id(self.compute(completed=["IDS 250"]))
        self.assertEqual(results["curriculum:humanities"]["status"], "met")
        self.assertEqual(results["curriculum:humanities"]["satisfying_courses"], ["IDS 250"])
        self.assertEqual(results["curriculum:social-science"]["status"], "not_met")
        self.assertEqual(results["curriculum:social-science"]["satisfying_courses"], [])

    def test_non_native_language_min_count_two_in_progress_mix(self):
        results = self.by_id(self.compute(completed=["LANG 101"], in_progress=["LANG 102"]))
        line = results["curriculum:non-native-language"]
        self.assertEqual(line["status"], "in_progress")
        self.assertNotEqual(line["status"], "met")

    def test_non_native_language_min_count_two_only_one_completed(self):
        results = self.by_id(self.compute(completed=["LANG 101"]))
        line = results["curriculum:non-native-language"]
        self.assertEqual(line["status"], "not_met")

    def test_every_line_has_term_none(self):
        results = self.compute(completed=["IDS 250", "LANG 101"], in_progress=["LANG 102"])
        for result in results:
            self.assertIsNone(result["term"])

    def test_duplicate_completed_course_code_is_not_double_counted(self):
        # A single real course listed twice (two course_id rows sharing one
        # code) must not satisfy a min_count=2 line by itself, and must not
        # leave a "phantom" duplicate available after being claimed.
        results = self.by_id(self.compute(completed=["LANG 101", "LANG 101"]))
        line = results["curriculum:non-native-language"]
        self.assertEqual(line["status"], "not_met")
        self.assertEqual(line["satisfying_courses"], ["LANG 101"])

    def test_results_are_in_fixed_id_order(self):
        results = self.compute()
        self.assertEqual(
            [r["requirement_line_id"] for r in results],
            [
                "curriculum:first-year-seminar",
                "curriculum:humanities",
                "curriculum:non-native-language",
                "curriculum:social-science",
            ],
        )


class GetProgressForSessionTests(DegreeProgressServiceFixture, unittest.TestCase):
    """Story 3.2's three envelope cases, against a real user_data.db built
    from the actual schema, alongside the same requirements.db/
    course_advising.db pair `ComputeProgramProgressTests` uses.
    """
    def setUp(self):
        super().setUp()
        self.user_db = Path(self.directory.name) / "user_test.db"
        with sqlite3.connect(self.user_db) as con:
            con.executescript((REPO_ROOT / "database/user_schema.sql").read_text())

    def _create_session_with_courses(self, token, courses):
        session_store.create_session(self.user_db, token, _now())
        session_store.save_profile(
            self.user_db, token, class_year="Sophomore", interests=[], majors=[], minors=[],
            now=_now(), courses=courses,
        )

    def get_progress(self, token):
        return get_progress_for_session(
            "curriculum", token, self.user_db, self.requirements_db, self.catalog_db,
        )

    def test_unknown_token_is_a_session_not_found_error(self):
        result = self.get_progress("no-such-token")
        self.assertEqual(result, {"status": "error", "reason": "session_not_found"})

    def test_live_session_with_no_saved_profile_is_the_defensive_no_profile_case(self):
        session_store.create_session(self.user_db, "tok-no-profile", _now())
        result = self.get_progress("tok-no-profile")
        self.assertEqual(result, {"status": "no_profile", "lines": []})

    def test_saved_profile_returns_ok_with_evaluated_lines_split_by_course_status(self):
        self._create_session_with_courses("tok-ok", [
            {"course_id": "001", "code": "IDS 250", "status": "completed"},
            {"course_id": "020", "code": "LANG 101", "status": "current"},
        ])
        result = self.get_progress("tok-ok")
        self.assertEqual(result["status"], "ok")
        by_id = {line["requirement_line_id"]: line for line in result["lines"]}
        # IDS 250 ('completed') satisfies Humanities.
        self.assertEqual(by_id["curriculum:humanities"]["status"], "met")
        self.assertEqual(by_id["curriculum:humanities"]["satisfying_courses"], ["IDS 250"])
        # LANG 101 ('current') alone isn't enough for the min_count=2 language line.
        self.assertEqual(by_id["curriculum:non-native-language"]["status"], "not_met")


class GetMajorProgressForSessionTests(DegreeProgressServiceFixture, unittest.TestCase):
    """Covers spec-4-4's `get_major_progress_for_session` envelope cases.

    Reuses the same `requirements_db`/`catalog_db` fixture pair as
    `GetProgressForSessionTests` (its 'curriculum' program/lines stand in
    for an authored major's checklist here -- the function doesn't care
    which program_id it's handed) alongside a synthetic
    `programs.json`/`program_requirement_links.json` pair, so these tests
    never touch the real data/programs/ files.
    """
    def setUp(self):
        super().setUp()
        self.user_db = Path(self.directory.name) / "user_test.db"
        with sqlite3.connect(self.user_db) as con:
            con.executescript((REPO_ROOT / "database/user_schema.sql").read_text())

        self.programs_path = Path(self.directory.name) / "programs.json"
        self.programs_path.write_text(json.dumps([
            {"code": "CS", "name": "Computer Science - BA", "type": "major"},
            {"code": "GS", "name": "Globalization Studies", "type": "major"},
        ]), encoding="utf-8")

        self.links_path = Path(self.directory.name) / "program_requirement_links.json"
        self.links_path.write_text(json.dumps({"programs": [
            {"code": "CS", "program_type": "major", "program_id": "curriculum", "note": None},
            {"code": "GS", "program_type": "major", "program_id": None, "note": "needs review."},
        ]}), encoding="utf-8")

    def _create_session_with_profile(self, token, majors, courses=()):
        session_store.create_session(self.user_db, token, _now())
        session_store.save_profile(
            self.user_db, token, class_year="Sophomore", interests=[], majors=majors, minors=[],
            now=_now(), courses=list(courses),
        )

    def get_major_progress(self, token):
        return get_major_progress_for_session(
            token, self.user_db, self.requirements_db, self.catalog_db,
            programs_path=self.programs_path, catalog_links_path=self.links_path,
        )

    def test_unknown_token_is_a_session_not_found_error(self):
        result = self.get_major_progress("no-such-token")
        self.assertEqual(result, {"status": "error", "reason": "session_not_found"})

    def test_live_session_with_no_saved_profile_is_the_defensive_no_profile_case(self):
        session_store.create_session(self.user_db, "tok-no-profile", _now())
        result = self.get_major_progress("tok-no-profile")
        self.assertEqual(result, {"status": "no_profile", "lines": []})

    def test_no_major_declared_is_not_applicable(self):
        self._create_session_with_profile("tok-undecided", majors=[])
        result = self.get_major_progress("tok-undecided")
        self.assertEqual(result, {"status": "not_applicable", "lines": []})

    def test_major_with_no_authored_checklist_is_unavailable(self):
        self._create_session_with_profile(
            "tok-unavailable", majors=[{"program": "Globalization Studies", "status": "declared"}],
        )
        result = self.get_major_progress("tok-unavailable")
        self.assertEqual(result, {"status": "unavailable", "lines": []})

    def test_declared_major_with_authored_checklist_returns_ok_with_evaluated_lines(self):
        self._create_session_with_profile(
            "tok-ok", majors=[{"program": "Computer Science - BA", "status": "declared"}],
            courses=[{"course_id": "001", "code": "IDS 250", "status": "completed"}],
        )
        result = self.get_major_progress("tok-ok")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["program_id"], "curriculum")
        self.assertEqual(result["title"], "Computer Science - BA")
        by_id = {line["requirement_line_id"]: line for line in result["lines"]}
        self.assertEqual(by_id["curriculum:humanities"]["status"], "met")

    def test_declared_major_wins_over_intended_regardless_of_list_position(self):
        self._create_session_with_profile(
            "tok-priority",
            majors=[
                {"program": "Globalization Studies", "status": "intended"},
                {"program": "Computer Science - BA", "status": "declared"},
            ],
        )
        result = self.get_major_progress("tok-priority")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["program_id"], "curriculum")


class GetMinorProgressForSessionTests(DegreeProgressServiceFixture, unittest.TestCase):
    """Mirrors `GetMajorProgressForSessionTests` exactly (spec-4-5) -- same
    envelope cases, scoped to `minors`/catalog `minor` entries via its own
    synthetic `programs.json`/`program_requirement_links.json` pair."""

    def setUp(self):
        super().setUp()
        self.user_db = Path(self.directory.name) / "user_test.db"
        with sqlite3.connect(self.user_db) as con:
            con.executescript((REPO_ROOT / "database/user_schema.sql").read_text())

        self.programs_path = Path(self.directory.name) / "programs.json"
        self.programs_path.write_text(json.dumps([
            {"code": "CS-M", "name": "Computer Science-M", "type": "minor"},
            {"code": "CLA-M", "name": "Classics-M", "type": "minor"},
        ]), encoding="utf-8")

        self.links_path = Path(self.directory.name) / "program_requirement_links.json"
        self.links_path.write_text(json.dumps({"programs": [
            {"code": "CS-M", "program_type": "minor", "program_id": "curriculum", "note": None},
            {"code": "CLA-M", "program_type": "minor", "program_id": None, "note": "ambiguous."},
        ]}), encoding="utf-8")

    def _create_session_with_profile(self, token, minors, courses=()):
        session_store.create_session(self.user_db, token, _now())
        session_store.save_profile(
            self.user_db, token, class_year="Sophomore", interests=[], majors=[], minors=minors,
            now=_now(), courses=list(courses),
        )

    def get_minor_progress(self, token):
        return get_minor_progress_for_session(
            token, self.user_db, self.requirements_db, self.catalog_db,
            programs_path=self.programs_path, catalog_links_path=self.links_path,
        )

    def test_unknown_token_is_a_session_not_found_error(self):
        result = self.get_minor_progress("no-such-token")
        self.assertEqual(result, {"status": "error", "reason": "session_not_found"})

    def test_live_session_with_no_saved_profile_is_the_defensive_no_profile_case(self):
        session_store.create_session(self.user_db, "tok-no-profile-m", _now())
        result = self.get_minor_progress("tok-no-profile-m")
        self.assertEqual(result, {"status": "no_profile", "lines": []})

    def test_no_minor_declared_is_not_applicable(self):
        self._create_session_with_profile("tok-undecided-m", minors=[])
        result = self.get_minor_progress("tok-undecided-m")
        self.assertEqual(result, {"status": "not_applicable", "lines": []})

    def test_minor_with_no_authored_checklist_is_unavailable(self):
        self._create_session_with_profile(
            "tok-unavailable-m", minors=[{"program": "Classics-M", "status": "declared"}],
        )
        result = self.get_minor_progress("tok-unavailable-m")
        self.assertEqual(result, {"status": "unavailable", "lines": []})

    def test_declared_minor_with_authored_checklist_returns_ok_with_evaluated_lines(self):
        self._create_session_with_profile(
            "tok-ok-m", minors=[{"program": "Computer Science-M", "status": "declared"}],
            courses=[{"course_id": "001", "code": "IDS 250", "status": "completed"}],
        )
        result = self.get_minor_progress("tok-ok-m")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["program_id"], "curriculum")
        self.assertEqual(result["title"], "Computer Science-M")
        by_id = {line["requirement_line_id"]: line for line in result["lines"]}
        self.assertEqual(by_id["curriculum:humanities"]["status"], "met")

    def test_declared_minor_wins_over_intended_regardless_of_list_position(self):
        self._create_session_with_profile(
            "tok-priority-m",
            minors=[
                {"program": "Classics-M", "status": "intended"},
                {"program": "Computer Science-M", "status": "declared"},
            ],
        )
        result = self.get_minor_progress("tok-priority-m")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["program_id"], "curriculum")


class ResolveSatisfyingCodesTests(unittest.TestCase):
    """_resolve_satisfying_codes's dispatch, including its defensive branch
    for a resolution_kind the schema's own CHECK constraint should already
    rule out at the DB layer -- but the function must still fail loudly,
    not silently, if it's ever handed one directly.
    """
    def test_unknown_resolution_kind_raises_value_error(self):
        line = {"resolution_kind": "bogus"}
        with self.assertRaises(ValueError):
            _resolve_satisfying_codes(line, catalog_db_path="unused")

    def test_subject_range_dispatches_to_resolve_subject_range_courses(self):
        # Synthetic fixture, same pattern noted in requirement_store.py's own
        # docstring for 'courses' -- no real v1 row uses 'subject_range' yet.
        line = {
            "resolution_kind": "subject_range",
            "satisfying_subject": "ENG",
            "satisfying_min_number": 210,
            "satisfying_max_number": 289,
        }
        with patch.object(
            requirement_store, "resolve_subject_range_courses", return_value=["ENG 211", "ENG 289"],
        ) as resolve:
            result = _resolve_satisfying_codes(line, catalog_db_path="fake-catalog-path")

        self.assertEqual(result, ["ENG 211", "ENG 289"])
        resolve.assert_called_once_with("ENG", 210, 289, "fake-catalog-path")


if __name__ == "__main__":
    unittest.main()
