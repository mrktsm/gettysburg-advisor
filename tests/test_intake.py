"""Service + route tests for the intake board (spec-1-2)."""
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
        catalogs = intake_service.get_catalogs()
        major_name = catalogs["majors"][0]
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            majors=[{"program": major_name, "status": "maybe"}],
        )
        self.assertEqual(result["status"], "error")

    def test_untouched_toggle_defaults_to_intended(self):
        catalogs = intake_service.get_catalogs()
        major_name = catalogs["majors"][0]
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            majors=[{"program": major_name}],  # no status key at all
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["majors"], [{"program": major_name, "status": "intended"}])

    def test_declared_status_round_trips(self):
        catalogs = intake_service.get_catalogs()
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

    def test_resave_creates_a_new_newest_profile_row(self):
        intake_service.update_profile(self.user_db, self.token, class_year="First-year", now=_now())
        first = intake_service.get_profile(self.user_db, self.token)["profile"]
        intake_service.update_profile(self.user_db, self.token, class_year="Sophomore", now=_now())
        second = intake_service.get_profile(self.user_db, self.token)["profile"]
        self.assertNotEqual(first["profile_id"], second["profile_id"])
        self.assertEqual(second["class_year"], "Sophomore")


class GetCatalogsServiceTests(unittest.TestCase):
    def test_catalogs_are_filtered_by_type_and_source(self):
        catalogs = intake_service.get_catalogs()
        self.assertEqual(len(catalogs["majors"]), 46)
        self.assertEqual(len(catalogs["minors"]), 37)
        self.assertEqual(len(catalogs["interests"]), 65)
        # degree/concentration/none/prp entries must never leak into majors/minors.
        self.assertNotIn("Bachelor of Arts - BA", catalogs["majors"])
        self.assertNotIn("Bachelor of Arts - BA", catalogs["minors"])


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


if __name__ == "__main__":
    unittest.main()
