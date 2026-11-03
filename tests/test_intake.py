"""Service + route tests for the intake board (spec-1-2)."""
import json
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from server.app import create_app
from server.services import intake as intake_service
from server.stores import session_store
from tests.test_sessions import UserDatabaseFixture


def _now():
    return datetime.now(timezone.utc).isoformat()


class UpdateProfileServiceTests(UserDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.token = session_store.create_session(self.user_db, "tok-1", _now())["token"]

    def test_every_optional_field_blank_still_saves(self):
        result = intake_service.update_profile(self.user_db, self.token, class_year="First-year", now=_now())
        self.assertEqual(result["status"], "ok")
        profile = result["profile"]
        self.assertEqual(profile["class_year"], "First-year")
        self.assertEqual(profile["interests"], [])
        self.assertEqual(profile["majors"], [])
        self.assertEqual(profile["minors"], [])

    def test_out_of_range_class_year_is_a_plain_error_not_an_exception(self):
        result = intake_service.update_profile(self.user_db, self.token, class_year="Junior", now=_now())
        self.assertEqual(result["status"], "error")
        self.assertIn("message", result)

    def test_unrecognized_major_code_is_a_plain_error(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(),
            majors=[{"program": "Not A Real Major", "status": "declared"}],
        )
        self.assertEqual(result["status"], "error")

    def test_unrecognized_minor_code_is_a_plain_error(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(),
            minors=[{"program": "Not A Real Minor", "status": "declared"}],
        )
        self.assertEqual(result["status"], "error")

    def test_invalid_status_is_a_plain_error(self):
        catalogs = intake_service.get_catalogs(self.catalog_db)
        major_name = catalogs["majors"][0]
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            majors=[{"program": major_name, "status": "maybe"}],
        )
        self.assertEqual(result["status"], "error")

    def test_untouched_toggle_defaults_to_intended(self):
        catalogs = intake_service.get_catalogs(self.catalog_db)
        major_name = catalogs["majors"][0]
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            majors=[{"program": major_name}],  # no status key at all
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["majors"], [{"program": major_name, "status": "intended"}])

    def test_declared_status_round_trips(self):
        catalogs = intake_service.get_catalogs(self.catalog_db)
        major_name = catalogs["majors"][0]
        minor_name = catalogs["minors"][0]
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(),
            majors=[{"program": major_name, "status": "declared"}],
            minors=[{"program": minor_name, "status": "intended"}],
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["majors"], [{"program": major_name, "status": "declared"}])
        self.assertEqual(result["profile"]["minors"], [{"program": minor_name, "status": "intended"}])

    def test_interests_accept_a_free_typed_custom_entry(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            interests=["Underwater Basket Weaving"],
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["interests"], ["Underwater Basket Weaving"])

    def test_unknown_token_is_a_plain_error(self):
        result = intake_service.update_profile(self.user_db, "no-such-token", class_year="First-year", now=_now())
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "session_not_found")

    def test_courses_without_a_catalog_db_path_is_a_plain_error_not_a_typeerror(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            courses=[{"course_id": "001", "code": "CS 1", "status": "completed"}],
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "invalid")

    def test_duplicate_course_within_one_submission_is_a_plain_error(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            courses=[
                {"course_id": "001", "code": "CS 1", "status": "completed"},
                {"course_id": "001", "code": "CS 1", "status": "current"},
            ],
            catalog_db_path=self.catalog_db,
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "invalid")

    def test_valid_courses_save_with_their_own_status(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(),
            courses=[
                {"course_id": "001", "code": "CS 1", "status": "completed"},
                {"course_id": "002", "code": "CS 2", "status": "current"},
            ],
            catalog_db_path=self.catalog_db,
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["courses"], [
            {"course_id": "001", "code": "CS 1", "status": "completed"},
            {"course_id": "002", "code": "CS 2", "status": "current"},
        ])

    def test_duplicate_code_different_course_id_both_save_as_distinct_rows(self):
        # ARTH 322 regular vs. Honors-style duplicate: same code, identical
        # title, different course_id — both must be independently selectable
        # and save as distinct rows (uniqueness is per course_id, not code).
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            courses=[
                {"course_id": "004", "code": "ARTH 322", "status": "completed"},
                {"course_id": "005", "code": "ARTH 322", "status": "current"},
            ],
            catalog_db_path=self.catalog_db,
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["courses"], [
            {"course_id": "004", "code": "ARTH 322", "status": "completed"},
            {"course_id": "005", "code": "ARTH 322", "status": "current"},
        ])

    def test_administrative_course_is_rejected(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            courses=[{"course_id": "003", "code": "CS 9", "status": "completed"}],
            catalog_db_path=self.catalog_db,
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "invalid")

    def test_course_not_in_catalog_is_a_plain_error_not_an_exception(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            courses=[{"course_id": "999", "code": "ZZ 999", "status": "completed"}],
            catalog_db_path=self.catalog_db,
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "invalid")

    def test_invalid_course_status_is_a_plain_error(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            courses=[{"course_id": "001", "code": "CS 1", "status": "enrolled"}],
            catalog_db_path=self.catalog_db,
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "invalid")

    def test_no_courses_selected_still_saves_and_reaches_chat(self):
        result = intake_service.update_profile(self.user_db, self.token, class_year="First-year", now=_now())
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["courses"], [])

    def test_unique_constraint_backstops_a_double_insert_of_the_same_course(self):
        # The same bug class Story 1.2's review caught for majors/minors: a
        # double-click race on the client is deduped in onAdd, but the DB's
        # UNIQUE(profile_id, course_id, code) is the backstop if it weren't.
        result = intake_service.update_profile(self.user_db, self.token, class_year="First-year", now=_now())
        profile_id = result["profile"]["profile_id"]
        import sqlite3
        with sqlite3.connect(self.user_db) as con:
            con.execute(
                "INSERT INTO profile_courses (profile_id, course_id, code, status) VALUES (?, ?, ?, ?)",
                (profile_id, "001", "CS 1", "completed"),
            )
            with self.assertRaises(sqlite3.IntegrityError):
                con.execute(
                    "INSERT INTO profile_courses (profile_id, course_id, code, status) VALUES (?, ?, ?, ?)",
                    (profile_id, "001", "CS 1", "current"),
                )


class GetProfileServiceTests(UserDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.token = session_store.create_session(self.user_db, "tok-2", _now())["token"]

    def test_no_profile_yet_returns_ok_with_none(self):
        result = intake_service.get_profile(self.user_db, self.token)
        self.assertEqual(result, {"status": "ok", "profile": None})

    def test_saved_profile_resumes_on_refresh(self):
        intake_service.update_profile(self.user_db, self.token, class_year="Sophomore", now=_now())
        result = intake_service.get_profile(self.user_db, self.token)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["class_year"], "Sophomore")

    def test_unknown_token_is_an_error(self):
        result = intake_service.get_profile(self.user_db, "bogus")
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "session_not_found")

    def test_saved_courses_resume_on_refresh(self):
        intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(),
            courses=[{"course_id": "001", "code": "CS 1", "status": "current"}],
            catalog_db_path=self.catalog_db,
        )
        result = intake_service.get_profile(self.user_db, self.token)
        self.assertEqual(result["profile"]["courses"], [{"course_id": "001", "code": "CS 1", "status": "current"}])

    def test_resave_creates_a_new_newest_profile_row(self):
        intake_service.update_profile(self.user_db, self.token, class_year="First-year", now=_now())
        first = intake_service.get_profile(self.user_db, self.token)["profile"]
        intake_service.update_profile(self.user_db, self.token, class_year="Sophomore", now=_now())
        second = intake_service.get_profile(self.user_db, self.token)["profile"]
        self.assertNotEqual(first["profile_id"], second["profile_id"])
        self.assertEqual(second["class_year"], "Sophomore")


class GetCatalogsServiceTests(UserDatabaseFixture, unittest.TestCase):
    def test_catalogs_are_filtered_by_type_and_source(self):
        catalogs = intake_service.get_catalogs(self.catalog_db)
        self.assertEqual(len(catalogs["majors"]), 46)
        self.assertEqual(len(catalogs["minors"]), 37)
        self.assertEqual(len(catalogs["interests"]), 65)
        # degree/concentration/none/prp entries must never leak into majors/minors.
        self.assertNotIn("Bachelor of Arts - BA", catalogs["majors"])
        self.assertNotIn("Bachelor of Arts - BA", catalogs["minors"])

    def test_courses_list_excludes_administrative_rows_and_keeps_duplicate_codes_separate(self):
        catalogs = intake_service.get_catalogs(self.catalog_db)
        codes = [c["code"] for c in catalogs["courses"]]
        self.assertIn("CS 1", codes)
        self.assertNotIn("CS 9", codes)  # administrative placeholder, excluded
        arth = [c for c in catalogs["courses"] if c["code"] == "ARTH 322"]
        self.assertEqual(len(arth), 2)
        self.assertEqual({c["course_id"] for c in arth}, {"004", "005"})
        # Identical titles across the duplicate-code pair is an accepted quirk.
        self.assertEqual(arth[0]["title"], arth[1]["title"])


class IntakeRouteTests(UserDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.token = self.client.post("/sessions").json()["token"]

    def _headers(self):
        return {"X-Session-Id": self.token}

    def test_catalogs_route_returns_option_lists(self):
        response = self.client.get("/intake/catalogs")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body["majors"]), 46)
        self.assertEqual(len(body["minors"]), 37)
        self.assertEqual(len(body["interests"]), 65)
        codes = [c["code"] for c in body["courses"]]
        self.assertIn("CS 1", codes)
        self.assertNotIn("CS 9", codes)
        self.assertEqual(set(body["courses"][0].keys()), {"course_id", "code", "title", "subject"})

    def test_post_profile_with_courses_saves_and_resumes(self):
        response = self.client.post(
            "/intake/profile",
            json={
                "class_year": "First-year",
                "courses": [
                    {"course_id": "001", "code": "CS 1", "status": "completed"},
                    {"course_id": "002", "code": "CS 2", "status": "current"},
                ],
            },
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["profile"]["courses"], [
            {"course_id": "001", "code": "CS 1", "status": "completed"},
            {"course_id": "002", "code": "CS 2", "status": "current"},
        ])
        resumed = self.client.get("/intake/profile", headers=self._headers())
        self.assertEqual(resumed.json()["profile"]["courses"], [
            {"course_id": "001", "code": "CS 1", "status": "completed"},
            {"course_id": "002", "code": "CS 2", "status": "current"},
        ])

    def test_post_profile_with_a_course_not_in_the_catalog_is_422(self):
        response = self.client.post(
            "/intake/profile",
            json={"class_year": "First-year", "courses": [{"course_id": "999", "code": "ZZ 999", "status": "completed"}]},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["status"], "error")

    def test_post_profile_with_a_duplicate_course_in_payload_is_422_not_500(self):
        response = self.client.post(
            "/intake/profile",
            json={
                "class_year": "First-year",
                "courses": [
                    {"course_id": "001", "code": "CS 1", "status": "completed"},
                    {"course_id": "001", "code": "CS 1", "status": "current"},
                ],
            },
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["status"], "error")

    def test_post_profile_blank_optionals_reaches_200(self):
        response = self.client.post(
            "/intake/profile", json={"class_year": "First-year"}, headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")

    def test_post_profile_invalid_class_year_is_422(self):
        response = self.client.post(
            "/intake/profile", json={"class_year": "Senior"}, headers=self._headers(),
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["status"], "error")

    def test_post_profile_missing_session_is_410(self):
        response = self.client.post("/intake/profile", json={"class_year": "First-year"})
        self.assertEqual(response.status_code, 410)

    def test_get_profile_resumes_saved_state(self):
        catalogs = self.client.get("/intake/catalogs").json()
        major_name = catalogs["majors"][0]
        self.client.post(
            "/intake/profile",
            json={
                "class_year": "Sophomore",
                "interests": ["Computer Science"],
                "majors": [{"program": major_name, "status": "declared"}],
            },
            headers=self._headers(),
        )
        response = self.client.get("/intake/profile", headers=self._headers())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["profile"]["class_year"], "Sophomore")
        self.assertEqual(body["profile"]["majors"], [{"program": major_name, "status": "declared"}])

    def test_get_profile_with_no_saved_profile_is_200_with_null(self):
        response = self.client.get("/intake/profile", headers=self._headers())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok", "profile": None})

    def test_get_profile_missing_session_is_410(self):
        response = self.client.get("/intake/profile")
        self.assertEqual(response.status_code, 410)

    def test_get_profile_maps_session_not_found_to_410(self):
        # The route's own mapping, independent of whether this is reachable
        # past require_session's own 410 guard in practice.
        with patch.object(
            intake_service, "get_profile",
            return_value={"status": "error", "reason": "session_not_found", "message": "boom"},
        ):
            response = self.client.get("/intake/profile", headers=self._headers())
        self.assertEqual(response.status_code, 410)
        self.assertEqual(response.json()["status"], "error")

    def test_get_profile_maps_other_errors_to_422_not_410(self):
        with patch.object(
            intake_service, "get_profile",
            return_value={"status": "error", "reason": "invalid", "message": "boom"},
        ):
            response = self.client.get("/intake/profile", headers=self._headers())
        self.assertEqual(response.status_code, 422)


class IntakeEmailRouteTests(UserDatabaseFixture, unittest.TestCase):
    """`POST /intake/profile` with an `email` requested (spec-1-6): the save
    always succeeds; only the sibling `email_status`/`email_message` fields
    vary. Both `server.config.smtp_settings` and
    `server.services.email.send_intake_export` are mocked at the route's own
    import names — no real network call anywhere in this class.
    """
    def setUp(self):
        super().setUp()
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.token = self.client.post("/sessions").json()["token"]

    def _headers(self):
        return {"X-Session-Id": self.token}

    def test_no_email_given_has_no_email_status_key(self):
        with patch("server.routes.intake.smtp_settings") as mock_settings, \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/profile", json={"class_year": "First-year"}, headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertNotIn("email_status", body)
        self.assertNotIn("email_message", body)
        mock_settings.assert_not_called()
        mock_send.assert_not_called()

    def test_blank_email_is_treated_as_no_email_requested(self):
        with patch("server.routes.intake.smtp_settings") as mock_settings:
            response = self.client.post(
                "/intake/profile", json={"class_year": "First-year", "email": "   "}, headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("email_status", response.json())
        mock_settings.assert_not_called()

    def test_valid_send_reports_sent_and_save_still_succeeds(self):
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/profile",
                json={"class_year": "First-year", "email": "student@example.com"},
                headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["email_status"], "sent")
        mock_send.assert_called_once()
        # The export payload is the server-validated submission (re-read from
        # the just-saved profile), sent to the requested recipient — never
        # the raw client body.
        config, to_address, export_payload = mock_send.call_args[0]
        self.assertEqual(to_address, "student@example.com")
        saved_profile = body["profile"]
        self.assertEqual(export_payload, {
            "class_year": saved_profile["class_year"],
            "interests": saved_profile["interests"],
            "majors": saved_profile["majors"],
            "minors": saved_profile["minors"],
            "courses": saved_profile["courses"],
        })
        self.assertIsNone(mock_send.call_args.kwargs.get("summary_pdf_bytes"))  # AD-17's stub stays None

    def test_smtp_not_configured_is_failed_not_a_500(self):
        with patch("server.routes.intake.smtp_settings", return_value=None), \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/profile",
                json={"class_year": "First-year", "email": "student@example.com"},
                headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["email_status"], "failed")
        self.assertIn("email_message", body)
        mock_send.assert_not_called()

    def test_send_failure_is_reported_without_leaking_the_raw_exception(self):
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch(
                 "server.routes.intake.send_intake_export",
                 side_effect=OSError("[Errno 111] Connection refused: smtp.example.com"),
             ):
            response = self.client.post(
                "/intake/profile",
                json={"class_year": "First-year", "email": "student@example.com"},
                headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["email_status"], "failed")
        self.assertNotIn("Connection refused", json.dumps(body))
        self.assertNotIn("Errno", json.dumps(body))

    def test_email_requested_save_is_identical_to_save_without_email(self):
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_intake_export"):
            with_email = self.client.post(
                "/intake/profile",
                json={"class_year": "Sophomore", "email": "student@example.com"},
                headers=self._headers(),
            ).json()
        without_email = self.client.post(
            "/intake/profile", json={"class_year": "Sophomore"}, headers=self._headers(),
        ).json()
        self.assertEqual(with_email["profile"]["class_year"], without_email["profile"]["class_year"])
        self.assertEqual(with_email["profile"]["interests"], without_email["profile"]["interests"])
        self.assertEqual(with_email["profile"]["majors"], without_email["profile"]["majors"])
        self.assertEqual(with_email["profile"]["minors"], without_email["profile"]["minors"])
        self.assertEqual(with_email["profile"]["courses"], without_email["profile"]["courses"])


if __name__ == "__main__":
    unittest.main()
