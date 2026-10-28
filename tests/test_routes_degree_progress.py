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

    def test_live_session_with_no_saved_profile_is_200_with_empty_lines(self):
        token = self._new_session_token()

        response = self.client.get("/degree-progress/curriculum", headers=self._headers(token))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "no_profile", "lines": []})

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


if __name__ == "__main__":
    unittest.main()
