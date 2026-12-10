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
    missing_requirements_for_profile,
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

    def test_resolution_kind_is_passed_through(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="subject_range"), resolved_satisfying_codes=["ENG 211"],
            completed_courses=[], in_progress_courses=[],
        )
        self.assertEqual(result["resolution_kind"], "subject_range")

    def test_all_courses_is_none_for_attribute_subject_and_subject_range_kinds(self):
        for kind in ("attribute", "subject", "subject_range", "same_subject"):
            result = evaluate_requirement_line(
                _line(resolution_kind=kind), resolved_satisfying_codes=["ARTH 101"],
                completed_courses=["ARTH 101"], in_progress_courses=[],
            )
            self.assertIsNone(result["all_courses"])

    def test_same_subject_met_when_min_count_reached_within_one_subject(self):
        # spec-4-8's real reported bug: JPN 301 has no catalog attribute of
        # its own, but subject membership alone makes it eligible here.
        result = evaluate_requirement_line(
            _line(resolution_kind="same_subject", min_count=2),
            resolved_satisfying_codes=["JPN 101", "JPN 202", "JPN 301", "SPAN 101", "SPAN 202"],
            completed_courses=["JPN 202", "JPN 301"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(result["satisfying_courses"], ["JPN 202", "JPN 301"])

    def test_same_subject_matches_across_different_subjects_do_not_combine(self):
        # One Spanish + one French match must NOT add up to min_count=2 --
        # the whole point of this resolution_kind over a plain attribute
        # tag, which never enforced "same language" at all.
        result = evaluate_requirement_line(
            _line(resolution_kind="same_subject", min_count=2),
            resolved_satisfying_codes=["SPAN 101", "FREN 101"],
            completed_courses=["SPAN 101", "FREN 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        # Reports partial progress on the "winning" (alphabetically-first
        # among ties) subject only, never a cross-subject blend.
        self.assertEqual(result["satisfying_courses"], ["FREN 101"])

    def test_same_subject_in_progress_mix_within_one_subject(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="same_subject", min_count=2),
            resolved_satisfying_codes=["JPN 202", "JPN 301"],
            completed_courses=["JPN 202"], in_progress_courses=["JPN 301"],
        )
        self.assertEqual(result["status"], "in_progress")
        self.assertEqual(result["satisfying_courses"], ["JPN 202", "JPN 301"])

    def test_same_subject_no_matches_at_all_is_not_met_with_empty_list(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="same_subject", min_count=2),
            resolved_satisfying_codes=["JPN 202", "SPAN 101"],
            completed_courses=[], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(result["satisfying_courses"], [])

    def test_same_subject_picks_the_subject_with_the_most_partial_progress(self):
        # Two subjects with partial progress, neither reaching min_count --
        # the one with MORE matches wins, not just the alphabetically-first.
        result = evaluate_requirement_line(
            _line(resolution_kind="same_subject", min_count=3),
            resolved_satisfying_codes=["JPN 101", "JPN 202", "SPAN 101"],
            completed_courses=["JPN 101", "JPN 202", "SPAN 101"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(result["satisfying_courses"], ["JPN 101", "JPN 202"])

    def test_courses_kind_all_courses_shows_every_named_course_when_every_one_is_mandatory(self):
        # Core (spec-4-9): min_count equals the full pool size (all 4 named
        # courses individually mandatory) -- all 4 show up even though the
        # line isn't yet met (only 3 of the required 4 are done), not just
        # the 3 actually completed.
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=4),
            resolved_satisfying_codes=["A", "B", "C", "D"],
            completed_courses=["A", "B", "C"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(result["satisfying_courses"], ["A", "B", "C"])
        self.assertEqual(
            result["all_courses"],
            [
                {"code": "A", "status": "completed"},
                {"code": "B", "status": "completed"},
                {"code": "C", "status": "completed"},
                {"code": "D", "status": "not_taken"},
            ],
        )

    def test_courses_kind_pick_n_of_m_gets_no_all_courses_even_though_it_is_courses_kind(self):
        # spec-4-9's real reported bug: min_count (2) LESS than the pool
        # size (4) means this is really a pick-2-of-4 elective list (or an
        # either/or alternative embedded in an otherwise-mandatory list,
        # e.g. CS major's "CS 201 or MATH 215") -- showing every name with
        # its own status would wrongly imply the untaken ones are still
        # needed even once the line is already met via the others.
        # `all_courses` must be `None` here, same as attribute/subject
        # kinds, so the client falls through to the count-bar rendering.
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=2),
            resolved_satisfying_codes=["A", "B", "C", "D"],
            completed_courses=["A", "B", "C"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(result["satisfying_courses"], ["A", "B"])
        self.assertIsNone(result["all_courses"])

    def test_courses_kind_all_courses_marks_an_in_progress_named_course(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=3),
            resolved_satisfying_codes=["A", "B", "C"],
            completed_courses=["A"], in_progress_courses=["B"],
        )
        self.assertEqual(
            result["all_courses"],
            [
                {"code": "A", "status": "completed"},
                {"code": "B", "status": "in_progress"},
                {"code": "C", "status": "not_taken"},
            ],
        )

    def test_courses_kind_all_courses_preserves_authored_order_not_alphabetical(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=2),
            resolved_satisfying_codes=["Z 999", "A 1"],
            completed_courses=[], in_progress_courses=[],
        )
        self.assertEqual([entry["code"] for entry in result["all_courses"]], ["Z 999", "A 1"])

    def test_either_or_group_slot_is_met_by_either_alternative_shown_as_one_row(self):
        # The real reported bug, reproduced with the real CS major shape
        # (spec-4-9): computer-science-ba:core has 7 slots (min_count=7),
        # one of which is the group `["CS 201", "MATH 215"]` -- a student
        # who took CS 201 (not MATH 215) should see this line fully met,
        # with ONE "CS 201 or MATH 215" row marked completed, never two
        # conflicting rows (one "completed", one wrongly "not_taken").
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=7),
            resolved_satisfying_codes=[
                "CS 111", "CS 112", ["CS 201", "MATH 215"], "CS 216", "CS 221", "CS 301", "CS 440",
            ],
            completed_courses=["CS 111", "CS 112", "CS 201", "CS 216", "CS 221", "CS 301", "CS 440"],
            in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertIn("CS 201", result["satisfying_courses"])
        self.assertNotIn("MATH 215", result["satisfying_courses"])
        self.assertEqual(
            result["all_courses"],
            [
                {"code": "CS 111", "status": "completed"},
                {"code": "CS 112", "status": "completed"},
                {"code": "CS 201 or MATH 215", "status": "completed"},
                {"code": "CS 216", "status": "completed"},
                {"code": "CS 221", "status": "completed"},
                {"code": "CS 301", "status": "completed"},
                {"code": "CS 440", "status": "completed"},
            ],
        )

    def test_three_way_group_slot_label_uses_a_serial_comma(self):
        # anthropology-minor:core's real shape: "One from: ANTH 300, 323,
        # or 324" -- a 3-way group, not just a pair.
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=1),
            resolved_satisfying_codes=[["ANTH 300", "ANTH 323", "ANTH 324"]],
            completed_courses=["ANTH 323"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(
            result["all_courses"],
            [{"code": "ANTH 300, ANTH 323, or ANTH 324", "status": "completed"}],
        )

    def test_either_or_group_slot_not_yet_taken_shows_one_not_taken_row(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=2),
            resolved_satisfying_codes=["CS 111", ["CS 201", "MATH 215"]],
            completed_courses=["CS 111"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "not_met")
        self.assertEqual(
            result["all_courses"],
            [
                {"code": "CS 111", "status": "completed"},
                {"code": "CS 201 or MATH 215", "status": "not_taken"},
            ],
        )

    def test_either_or_group_slot_in_progress_via_one_alternative(self):
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=2),
            resolved_satisfying_codes=["CS 111", ["CS 201", "MATH 215"]],
            completed_courses=["CS 111"], in_progress_courses=["MATH 215"],
        )
        self.assertEqual(result["status"], "in_progress")
        self.assertIn("MATH 215", result["satisfying_courses"])
        self.assertEqual(
            result["all_courses"],
            [
                {"code": "CS 111", "status": "completed"},
                {"code": "CS 201 or MATH 215", "status": "in_progress"},
            ],
        )

    def test_either_or_group_completing_both_alternatives_only_claims_one(self):
        # A student who happens to take BOTH CS 201 and MATH 215 only
        # "uses" one of them for this slot -- the other stays unclaimed,
        # available for compute_program_progress's cross-line dedupe to
        # hand to some other line that might also reference it.
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=1),
            resolved_satisfying_codes=[["CS 201", "MATH 215"]],
            completed_courses=["CS 201", "MATH 215"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertEqual(result["satisfying_courses"], ["CS 201"])

    def test_courses_kind_pick_n_of_m_with_a_group_still_falls_back_to_elective_if_min_count_is_less_than_slot_count(self):
        # Defensive: grouping is only ever authored inside a fully-core
        # (min_count == slot count) line, but the elective fallback path
        # must still never crash if it somehow saw a group anyway.
        result = evaluate_requirement_line(
            _line(resolution_kind="courses", min_count=1),
            resolved_satisfying_codes=["A", ["B", "C"]],
            completed_courses=["B"], in_progress_courses=[],
        )
        self.assertEqual(result["status"], "met")
        self.assertIsNone(result["all_courses"])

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


class MissingRequirementsForProfileTests(DegreeProgressServiceFixture, unittest.TestCase):
    """`missing_requirements_for_profile` — the note `prompt.py:
    profile_note` folds in so show_courses prioritizes a still-missing
    requirement. Takes an already-loaded profile dict directly, reusing
    the same fixture's 'curriculum' program lines (no user_data.db
    involved; this function never looks one up itself).
    """
    def _profile(self, courses=(), majors=(), minors=()):
        return {"class_year": "Sophomore", "interests": [], "majors": list(majors),
                "minors": list(minors), "courses": list(courses)}

    def missing(self, **profile_kwargs):
        return missing_requirements_for_profile(
            self._profile(**profile_kwargs),
            requirements_db_path=self.requirements_db, catalog_db_path=self.catalog_db,
        )

    def test_none_profile_is_none(self):
        self.assertIsNone(missing_requirements_for_profile(
            None, requirements_db_path=self.requirements_db, catalog_db_path=self.catalog_db,
        ))

    def test_nothing_completed_lists_every_curriculum_line_with_examples(self):
        result = self.missing()
        by_name = {item["requirement_name"]: item for item in result["curriculum"]}
        self.assertEqual(set(by_name), {"Humanities", "Social Science", "Non-Native Language", "First-Year Seminar"})
        self.assertEqual(by_name["Humanities"]["status"], "not_met")
        self.assertEqual(by_name["Humanities"]["remaining"], 1)
        self.assertEqual(by_name["Humanities"]["example_courses"], ["IDS 250"])
        self.assertEqual(set(by_name["Non-Native Language"]["example_courses"]), {"LANG 101", "LANG 102"})
        self.assertEqual(result["majors"], [])
        self.assertEqual(result["minors"], [])

    def test_a_met_line_is_left_out_entirely(self):
        result = self.missing(courses=[{"course_id": "001", "code": "IDS 250", "status": "completed"}])
        names = {item["requirement_name"] for item in result["curriculum"]}
        self.assertNotIn("Humanities", names)

    def test_an_in_progress_course_narrows_examples_without_yet_meeting_min_count(self):
        # min_count=2 for this line; one in-progress course alone isn't enough
        # to flip it to "in_progress" (that needs completed+in_progress >= 2),
        # but it's still excluded from the example list -- already being taken.
        result = self.missing(courses=[{"course_id": "020", "code": "LANG 101", "status": "current"}])
        by_name = {item["requirement_name"]: item for item in result["curriculum"]}
        line = by_name["Non-Native Language"]
        self.assertEqual(line["status"], "not_met")
        self.assertEqual(line["remaining"], 1)
        self.assertEqual(line["example_courses"], ["LANG 102"])

    def test_two_in_progress_courses_reach_in_progress_status(self):
        result = self.missing(courses=[
            {"course_id": "020", "code": "LANG 101", "status": "current"},
            {"course_id": "021", "code": "LANG 102", "status": "current"},
        ])
        by_name = {item["requirement_name"]: item for item in result["curriculum"]}
        line = by_name["Non-Native Language"]
        self.assertEqual(line["status"], "in_progress")
        self.assertEqual(line["remaining"], 0)
        self.assertEqual(line["example_courses"], [])

    def test_a_course_already_taken_is_never_suggested_even_for_a_line_it_did_not_satisfy(self):
        # IDS 250 claims Humanities; Social Science is still not_met, but its
        # only pool course (the same IDS 250) is already completed, so there
        # is nothing left to concretely suggest for it.
        result = self.missing(courses=[{"course_id": "001", "code": "IDS 250", "status": "completed"}])
        by_name = {item["requirement_name"]: item for item in result["curriculum"]}
        self.assertEqual(by_name["Social Science"]["status"], "not_met")
        self.assertEqual(by_name["Social Science"]["example_courses"], [])


class MissingRequirementsForProfileProgramsTests(DegreeProgressServiceFixture, unittest.TestCase):
    """Major/minor sections of `missing_requirements_for_profile` — reuses
    `GetMajorProgressForSessionTests`'s synthetic programs.json/
    program_requirement_links.json pattern, and the same fixture's
    'curriculum' program lines standing in for an authored major checklist.
    """
    def setUp(self):
        super().setUp()
        self.programs_path = Path(self.directory.name) / "programs.json"
        self.programs_path.write_text(json.dumps([
            {"code": "CS", "name": "Computer Science - BA", "type": "major"},
            {"code": "GS", "name": "Globalization Studies", "type": "major"},
            {"code": "DS", "name": "Data Science", "type": "minor"},
        ]), encoding="utf-8")

        self.links_path = Path(self.directory.name) / "program_requirement_links.json"
        self.links_path.write_text(json.dumps({"programs": [
            {"code": "CS", "program_type": "major", "program_id": "curriculum", "note": None},
            {"code": "GS", "program_type": "major", "program_id": None, "note": "needs review."},
            {"code": "DS", "program_type": "minor", "program_id": "curriculum", "note": None},
        ]}), encoding="utf-8")

    def missing(self, majors=(), minors=(), courses=()):
        profile = {"class_year": "Sophomore", "interests": [], "majors": list(majors),
                   "minors": list(minors), "courses": list(courses)}
        return missing_requirements_for_profile(
            profile, requirements_db_path=self.requirements_db, catalog_db_path=self.catalog_db,
            programs_path=self.programs_path, catalog_links_path=self.links_path,
        )

    def test_a_resolved_major_gets_its_own_section_with_missing_items(self):
        result = self.missing(majors=[{"program": "Computer Science - BA", "status": "declared"}])
        self.assertEqual(len(result["majors"]), 1)
        self.assertEqual(result["majors"][0]["program"], "Computer Science - BA")
        self.assertTrue(result["majors"][0]["items"])

    def test_an_unresolved_major_is_silently_omitted(self):
        result = self.missing(majors=[{"program": "Globalization Studies", "status": "declared"}])
        self.assertEqual(result["majors"], [])

    def test_no_major_declared_is_an_empty_list_not_an_error(self):
        result = self.missing(majors=[])
        self.assertEqual(result["majors"], [])

    def test_minors_are_resolved_independently_of_majors(self):
        result = self.missing(minors=[{"program": "Data Science", "status": "intended"}])
        self.assertEqual(len(result["minors"]), 1)
        self.assertEqual(result["minors"][0]["program"], "Data Science")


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

    def test_live_session_with_no_saved_profile_still_evaluates_the_curriculum_checklist(self):
        # The Gettysburg Curriculum applies to every student regardless of profile
        # completeness -- zero completed courses still produces a real, "not met"
        # checklist, not a special no-profile case.
        session_store.create_session(self.user_db, "tok-no-profile", _now())
        result = self.get_progress("tok-no-profile")
        self.assertEqual(result["status"], "ok")
        self.assertTrue(result["lines"])
        self.assertTrue(all(line["status"] == "not_met" for line in result["lines"]))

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
        self.assertEqual(result, {"status": "not_applicable", "programs": []})

    def test_major_with_no_authored_checklist_is_its_own_unavailable_program_entry(self):
        self._create_session_with_profile(
            "tok-unavailable", majors=[{"program": "Globalization Studies", "status": "declared"}],
        )
        result = self.get_major_progress("tok-unavailable")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(len(result["programs"]), 1)
        entry = result["programs"][0]
        self.assertEqual(entry["program"], "Globalization Studies")
        self.assertEqual(entry["program_status"], "declared")
        self.assertFalse(entry["available"])
        self.assertIsNone(entry["program_id"])
        self.assertEqual(entry["lines"], [])

    def test_declared_major_with_authored_checklist_returns_ok_with_evaluated_lines(self):
        self._create_session_with_profile(
            "tok-ok", majors=[{"program": "Computer Science - BA", "status": "declared"}],
            courses=[{"course_id": "001", "code": "IDS 250", "status": "completed"}],
        )
        result = self.get_major_progress("tok-ok")
        self.assertEqual(result["status"], "ok")
        entry = result["programs"][0]
        self.assertTrue(entry["available"])
        self.assertEqual(entry["program_id"], "curriculum")
        self.assertEqual(entry["title"], "Computer Science - BA")
        by_id = {line["requirement_line_id"]: line for line in entry["lines"]}
        self.assertEqual(by_id["curriculum:humanities"]["status"], "met")

    def test_two_declared_majors_both_appear_in_list_order(self):
        self._create_session_with_profile(
            "tok-double",
            majors=[
                {"program": "Globalization Studies", "status": "declared"},
                {"program": "Computer Science - BA", "status": "declared"},
            ],
        )
        result = self.get_major_progress("tok-double")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(len(result["programs"]), 2)
        # List order mirrors the profile's own order, not reordered by
        # declared/intended priority (spec-4-7).
        self.assertEqual(result["programs"][0]["program"], "Globalization Studies")
        self.assertFalse(result["programs"][0]["available"])
        self.assertEqual(result["programs"][1]["program"], "Computer Science - BA")
        self.assertTrue(result["programs"][1]["available"])
        self.assertEqual(result["programs"][1]["program_id"], "curriculum")

    def test_both_declared_and_intended_majors_each_get_their_own_entry(self):
        self._create_session_with_profile(
            "tok-priority",
            majors=[
                {"program": "Globalization Studies", "status": "intended"},
                {"program": "Computer Science - BA", "status": "declared"},
            ],
        )
        result = self.get_major_progress("tok-priority")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(len(result["programs"]), 2)
        self.assertEqual(result["programs"][0]["program_status"], "intended")
        self.assertEqual(result["programs"][1]["program_status"], "declared")
        self.assertEqual(result["programs"][1]["program_id"], "curriculum")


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
        self.assertEqual(result, {"status": "not_applicable", "programs": []})

    def test_minor_with_no_authored_checklist_is_its_own_unavailable_program_entry(self):
        self._create_session_with_profile(
            "tok-unavailable-m", minors=[{"program": "Classics-M", "status": "declared"}],
        )
        result = self.get_minor_progress("tok-unavailable-m")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(len(result["programs"]), 1)
        entry = result["programs"][0]
        self.assertEqual(entry["program"], "Classics-M")
        self.assertFalse(entry["available"])
        self.assertIsNone(entry["program_id"])
        self.assertEqual(entry["lines"], [])

    def test_declared_minor_with_authored_checklist_returns_ok_with_evaluated_lines(self):
        self._create_session_with_profile(
            "tok-ok-m", minors=[{"program": "Computer Science-M", "status": "declared"}],
            courses=[{"course_id": "001", "code": "IDS 250", "status": "completed"}],
        )
        result = self.get_minor_progress("tok-ok-m")
        self.assertEqual(result["status"], "ok")
        entry = result["programs"][0]
        self.assertTrue(entry["available"])
        self.assertEqual(entry["program_id"], "curriculum")
        self.assertEqual(entry["title"], "Computer Science-M")
        by_id = {line["requirement_line_id"]: line for line in entry["lines"]}
        self.assertEqual(by_id["curriculum:humanities"]["status"], "met")

    def test_two_declared_minors_both_appear_in_list_order(self):
        self._create_session_with_profile(
            "tok-double-m",
            minors=[
                {"program": "Classics-M", "status": "declared"},
                {"program": "Computer Science-M", "status": "declared"},
            ],
        )
        result = self.get_minor_progress("tok-double-m")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(len(result["programs"]), 2)
        self.assertEqual(result["programs"][0]["program"], "Classics-M")
        self.assertFalse(result["programs"][0]["available"])
        self.assertEqual(result["programs"][1]["program"], "Computer Science-M")
        self.assertTrue(result["programs"][1]["available"])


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

    def test_same_subject_dispatches_to_resolve_same_subject_courses(self):
        line = {"resolution_kind": "same_subject", "satisfying_subjects": ["JPN", "SPAN"]}
        with patch.object(
            requirement_store, "resolve_same_subject_courses", return_value=["JPN 202", "SPAN 101"],
        ) as resolve:
            result = _resolve_satisfying_codes(line, catalog_db_path="fake-catalog-path")

        self.assertEqual(result, ["JPN 202", "SPAN 101"])
        resolve.assert_called_once_with(["JPN", "SPAN"], "fake-catalog-path")


if __name__ == "__main__":
    unittest.main()
