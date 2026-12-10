"""Route tests for Story 3.2's `GET /degree-progress/{program_id}` — real
HTTP via FastAPI's TestClient, covering the I/O & Edge-Case Matrix's
backend rows: a saved profile with a real GBC-tagged completed course, the
defensive no-profile race, and a missing/unknown session token.
"""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from server.app import create_app

REPO_ROOT = Path(__file__).resolve().parents[1]


class DegreeProgressRouteFixture:
    """A real user_data.db + course_advising.db + requirements.db trio: one
    GBC-tagged, intake-valid course (`CS 1`) satisfying one `curriculum`
    requirement line (`Humanities`), so a saved profile naming it reaches
    `status: "met"` end to end through the real HTTP route.
    """
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)

        self.user_db = Path(self.directory.name) / "user_test.db"
        with sqlite3.connect(self.user_db) as con:
            con.executescript((REPO_ROOT / "database/user_schema.sql").read_text())

        self.catalog_db = Path(self.directory.name) / "catalog_test.db"
        with sqlite3.connect(self.catalog_db) as con:
            con.executescript((REPO_ROOT / "database/schema.sql").read_text())
            con.executescript("""
                INSERT INTO subjects VALUES ('CS', 'Computer Science');
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('001', 'CS 1', 'CS', '1', 'Intro to Computer Science');
                INSERT INTO attribute_values (attribute, attribute_descr, value, value_descr)
                VALUES ('GBC', 'Gettysburg Curriculum', 'GHUM', 'MI-Humanities');
                INSERT INTO course_attributes (course_id, code, attribute, value)
                VALUES ('001', 'CS 1', 'GBC', 'GHUM');
            """)

        self.requirements_db = Path(self.directory.name) / "requirements_test.db"
        with sqlite3.connect(self.requirements_db) as con:
            con.executescript((REPO_ROOT / "database/requirements_schema.sql").read_text())
            con.execute(
                "INSERT INTO programs (program_id, program_type, title, source_url) "
                "VALUES ('curriculum', 'curriculum', 'Gettysburg Curriculum', NULL)"
            )
            con.execute(
                "INSERT INTO requirement_lines "
                "(id, program_id, requirement_name, resolution_kind, satisfying_attribute, satisfying_value, min_count) "
                "VALUES ('curriculum:humanities', 'curriculum', 'Humanities', 'attribute', 'GBC', 'GHUM', 1)"
            )

        app = create_app(
            db_path=self.catalog_db, user_db_path=self.user_db, requirements_db_path=self.requirements_db,
        )
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def _headers(self, token):
        return {"X-Session-Id": token}

    def _new_session_token(self):
        return self.client.post("/sessions").json()["token"]


class DegreeProgressRouteTests(DegreeProgressRouteFixture, unittest.TestCase):
    def test_saved_profile_with_a_real_gbc_tagged_completed_course_is_met(self):
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={
                "class_year": "First-year",
                "courses": [{"course_id": "001", "code": "CS 1", "status": "completed"}],
            },
            headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/curriculum", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        lines_by_id = {line["requirement_line_id"]: line for line in body["lines"]}
        self.assertEqual(lines_by_id["curriculum:humanities"]["status"], "met")
        self.assertEqual(lines_by_id["curriculum:humanities"]["satisfying_courses"], ["CS 1"])
        self.assertIsNone(lines_by_id["curriculum:humanities"]["term"])

    def test_live_session_with_no_saved_profile_still_evaluates_the_curriculum_checklist(self):
        token = self._new_session_token()

        response = self.client.get("/degree-progress/curriculum", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertTrue(body["lines"])

    def test_missing_session_header_is_410(self):
        response = self.client.get("/degree-progress/curriculum")
        self.assertEqual(response.status_code, 410)

    def test_unknown_session_token_is_410(self):
        response = self.client.get(
            "/degree-progress/curriculum", headers=self._headers("no-such-token"),
        )
        self.assertEqual(response.status_code, 410)

    def test_unknown_program_id_is_ok_with_no_lines_not_an_error(self):
        # No requirement_lines rows exist for this program_id -- a graceful
        # empty result, not a 4xx/5xx.
        token = self._new_session_token()
        self.client.post("/intake/profile", json={"class_year": "First-year"}, headers=self._headers(token))

        response = self.client.get("/degree-progress/no-such-program", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok", "lines": []})


class MajorProgressRouteTests(DegreeProgressRouteFixture, unittest.TestCase):
    """Covers spec-4-4's `GET /degree-progress/major` over real HTTP,
    including the route-ordering constraint: `/major` must resolve to
    `read_major_progress`, never be swallowed by `/{program_id}` matching
    'major' as a literal program_id.
    """
    def test_undecided_major_is_200_not_applicable(self):
        token = self._new_session_token()
        self.client.post(
            "/intake/profile", json={"class_year": "First-year", "majors": []}, headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/major", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "not_applicable", "programs": []})
        # Confirms no route-ordering shadowing: a shadowed request would hit
        # read_progress(program_id="major") instead, which has no
        # 'programs' for a nonexistent program_id but still answers "ok",
        # never "not_applicable" -- a status only this route's own handler
        # can ever produce.

    def test_major_with_no_authored_checklist_is_200_ok_with_an_unavailable_entry(self):
        # 'Globalization Studies' is one of program_requirement_links.json's
        # real needs_review codes (GS) -- no requirement_seeds.json program
        # was ever authored for it.
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={"class_year": "First-year", "majors": [{"program": "Globalization Studies", "status": "declared"}]},
            headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/major", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(len(body["programs"]), 1)
        entry = body["programs"][0]
        self.assertEqual(entry["program"], "Globalization Studies")
        self.assertFalse(entry["available"])
        self.assertIsNone(entry["program_id"])
        self.assertEqual(entry["lines"], [])

    def test_declared_major_with_an_authored_program_id_is_ok(self):
        # 'Computer Science - BA' resolves (via the real programs.json +
        # program_requirement_links.json) to program_id
        # 'computer-science-ba' -- this fixture's requirements_db has no
        # lines seeded for it, so 'lines' is empty, but the envelope must
        # still be 'ok' with the resolved program_id/title, unlike the
        # not_applicable case above.
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={"class_year": "First-year", "majors": [{"program": "Computer Science - BA", "status": "declared"}]},
            headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/major", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(len(body["programs"]), 1)
        entry = body["programs"][0]
        self.assertTrue(entry["available"])
        self.assertEqual(entry["program_id"], "computer-science-ba")
        self.assertEqual(entry["title"], "Computer Science - BA")
        self.assertEqual(entry["lines"], [])

    def test_two_real_declared_majors_both_appear_in_programs(self):
        # Covers the spec-4-7 multi-major case over real HTTP: one authored
        # major ('Computer Science - BA' -> 'computer-science-ba') and one
        # needs_review major ('Globalization Studies' -> no program_id),
        # both declared, both showing up in 'programs', in list order.
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={
                "class_year": "First-year",
                "majors": [
                    {"program": "Computer Science - BA", "status": "declared"},
                    {"program": "Globalization Studies", "status": "declared"},
                ],
            },
            headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/major", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(len(body["programs"]), 2)
        first, second = body["programs"]
        self.assertEqual(first["program"], "Computer Science - BA")
        self.assertTrue(first["available"])
        self.assertEqual(first["program_id"], "computer-science-ba")
        self.assertEqual(second["program"], "Globalization Studies")
        self.assertFalse(second["available"])
        self.assertIsNone(second["program_id"])

    def test_live_session_with_no_saved_profile_is_200_with_empty_lines(self):
        token = self._new_session_token()

        response = self.client.get("/degree-progress/major", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "no_profile", "lines": []})

    def test_missing_session_header_is_410(self):
        response = self.client.get("/degree-progress/major")
        self.assertEqual(response.status_code, 410)

    def test_unknown_session_token_is_410(self):
        response = self.client.get("/degree-progress/major", headers=self._headers("no-such-token"))
        self.assertEqual(response.status_code, 410)

    def test_major_route_never_shadowed_by_program_id_route(self):
        # A direct check that FastAPI dispatches '/degree-progress/major' to
        # read_major_progress, not read_progress(program_id='major') --
        # the latter would 200 with {"status": "ok", "lines": []} for any
        # unseeded program_id, masking a routing-order regression.
        token = self._new_session_token()
        self.client.post("/intake/profile", json={"class_year": "First-year"}, headers=self._headers(token))

        major_response = self.client.get("/degree-progress/major", headers=self._headers(token))
        generic_response = self.client.get("/degree-progress/major-literal-check", headers=self._headers(token))

        self.assertEqual(major_response.json(), {"status": "not_applicable", "programs": []})
        self.assertEqual(generic_response.json(), {"status": "ok", "lines": []})
        self.assertNotEqual(major_response.json(), generic_response.json())


class MinorProgressRouteTests(DegreeProgressRouteFixture, unittest.TestCase):
    """Mirrors `MajorProgressRouteTests` exactly (spec-4-5) -- same mechanism,
    scoped to `GET /degree-progress/minor` and real catalog `minor` codes.
    """
    def test_undecided_minor_is_200_not_applicable(self):
        token = self._new_session_token()
        self.client.post(
            "/intake/profile", json={"class_year": "First-year", "minors": []}, headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/minor", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "not_applicable", "programs": []})

    def test_minor_with_no_authored_checklist_is_200_ok_with_an_unavailable_entry(self):
        # 'Classics-M' is one of program_requirement_links.json's real
        # ambiguous_programs codes (CLA-M) -- no requirement_seeds.json
        # program was ever authored for it.
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={"class_year": "First-year", "minors": [{"program": "Classics-M", "status": "declared"}]},
            headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/minor", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(len(body["programs"]), 1)
        entry = body["programs"][0]
        self.assertEqual(entry["program"], "Classics-M")
        self.assertFalse(entry["available"])
        self.assertIsNone(entry["program_id"])
        self.assertEqual(entry["lines"], [])

    def test_declared_minor_with_an_authored_program_id_is_ok(self):
        # 'Computer Science-M' resolves (via the real programs.json +
        # program_requirement_links.json) to program_id
        # 'computer-science-minor' -- this fixture's requirements_db has no
        # lines seeded for it, so 'lines' is empty, but the envelope must
        # still be 'ok' with the resolved program_id/title.
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={"class_year": "First-year", "minors": [{"program": "Computer Science-M", "status": "declared"}]},
            headers=self._headers(token),
        )

        response = self.client.get("/degree-progress/minor", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(len(body["programs"]), 1)
        entry = body["programs"][0]
        self.assertTrue(entry["available"])
        self.assertEqual(entry["program_id"], "computer-science-minor")
        self.assertEqual(entry["title"], "Computer Science-M")
        self.assertEqual(entry["lines"], [])

    def test_live_session_with_no_saved_profile_is_200_with_empty_lines(self):
        token = self._new_session_token()

        response = self.client.get("/degree-progress/minor", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "no_profile", "lines": []})

    def test_missing_session_header_is_410(self):
        response = self.client.get("/degree-progress/minor")
        self.assertEqual(response.status_code, 410)

    def test_unknown_session_token_is_410(self):
        response = self.client.get("/degree-progress/minor", headers=self._headers("no-such-token"))
        self.assertEqual(response.status_code, 410)

    def test_minor_route_never_shadowed_by_program_id_route(self):
        token = self._new_session_token()
        self.client.post("/intake/profile", json={"class_year": "First-year"}, headers=self._headers(token))

        minor_response = self.client.get("/degree-progress/minor", headers=self._headers(token))
        generic_response = self.client.get("/degree-progress/minor-literal-check", headers=self._headers(token))

        self.assertEqual(minor_response.json(), {"status": "not_applicable", "programs": []})
        self.assertEqual(generic_response.json(), {"status": "ok", "lines": []})
        self.assertNotEqual(minor_response.json(), generic_response.json())


class CrossPanelDoubleCountingTests(DegreeProgressRouteFixture, unittest.TestCase):
    """spec-4-6: proves cross-panel double-counting is *allowed* -- a course
    satisfying a line in two different programs' checklists counts toward
    both, independently, over real HTTP across all three panels. No
    production code changes this story (see the spec's Intent) -- these
    tests exist because nothing previously exercised this directly.

    Extends the inherited fixture's `requirements_db`/`catalog_db` (already
    seeded with the 'curriculum' program/'CS 1' course) with a real major
    (`computer-science-ba`) and real minor (`computer-science-minor`)
    program, each with one `courses`-resolution line, plus a second catalog
    course (`CS 2`). Uses the *real* `programs.json`/
    `program_requirement_links.json` (routes default to them, unoverridden)
    so `GET /degree-progress/major`/`minor` resolve 'Computer Science - BA'/
    'Computer Science-M' exactly as a real student's profile would.
    """
    def setUp(self):
        super().setUp()
        with sqlite3.connect(self.catalog_db) as con:
            con.executescript("""
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('002', 'CS 2', 'CS', '2', 'Data Structures');
            """)
        with sqlite3.connect(self.requirements_db) as con:
            con.executescript("""
                INSERT INTO programs (program_id, program_type, title, source_url)
                VALUES ('computer-science-ba', 'major', 'Computer Science Major, BA', NULL);
                INSERT INTO programs (program_id, program_type, title, source_url)
                VALUES ('computer-science-minor', 'minor', 'Computer Science Minor', NULL);
                INSERT INTO requirement_lines
                    (id, program_id, requirement_name, resolution_kind, satisfying_courses, min_count)
                VALUES ('cs-ba:intro', 'computer-science-ba', 'Intro course', 'courses', '["CS 1", "CS 2"]', 1);
                INSERT INTO requirement_lines
                    (id, program_id, requirement_name, resolution_kind, satisfying_courses, min_count)
                VALUES ('cs-minor:intro', 'computer-science-minor', 'Intro course', 'courses', '["CS 2"]', 1);
            """)

    def test_one_course_satisfies_both_a_curriculum_line_and_a_major_line(self):
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={
                "class_year": "First-year",
                "majors": [{"program": "Computer Science - BA", "status": "declared"}],
                "courses": [{"course_id": "001", "code": "CS 1", "status": "completed"}],
            },
            headers=self._headers(token),
        )

        curriculum = self.client.get("/degree-progress/curriculum", headers=self._headers(token)).json()
        major = self.client.get("/degree-progress/major", headers=self._headers(token)).json()

        curriculum_lines = {line["requirement_line_id"]: line for line in curriculum["lines"]}
        self.assertEqual(curriculum_lines["curriculum:humanities"]["status"], "met")
        self.assertEqual(curriculum_lines["curriculum:humanities"]["satisfying_courses"], ["CS 1"])

        self.assertEqual(major["status"], "ok")
        major_lines = {line["requirement_line_id"]: line for line in major["programs"][0]["lines"]}
        self.assertEqual(major_lines["cs-ba:intro"]["status"], "met")
        self.assertEqual(major_lines["cs-ba:intro"]["satisfying_courses"], ["CS 1"])
        # Same course ("CS 1"), two independent panels, both "met" -- neither
        # call's pool was depleted by the other.

    def test_one_course_satisfies_both_a_major_line_and_a_minor_line(self):
        token = self._new_session_token()
        self.client.post(
            "/intake/profile",
            json={
                "class_year": "First-year",
                "majors": [{"program": "Computer Science - BA", "status": "declared"}],
                "minors": [{"program": "Computer Science-M", "status": "declared"}],
                "courses": [{"course_id": "002", "code": "CS 2", "status": "completed"}],
            },
            headers=self._headers(token),
        )

        major = self.client.get("/degree-progress/major", headers=self._headers(token)).json()
        minor = self.client.get("/degree-progress/minor", headers=self._headers(token)).json()

        self.assertEqual(major["status"], "ok")
        major_lines = {line["requirement_line_id"]: line for line in major["programs"][0]["lines"]}
        self.assertEqual(major_lines["cs-ba:intro"]["status"], "met")
        self.assertEqual(major_lines["cs-ba:intro"]["satisfying_courses"], ["CS 2"])

        self.assertEqual(minor["status"], "ok")
        minor_lines = {line["requirement_line_id"]: line for line in minor["programs"][0]["lines"]}
        self.assertEqual(minor_lines["cs-minor:intro"]["status"], "met")
        self.assertEqual(minor_lines["cs-minor:intro"]["satisfying_courses"], ["CS 2"])
        # Same course ("CS 2"), major and minor panels, both "met".


if __name__ == "__main__":
    unittest.main()
