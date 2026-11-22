"""The `update_profile` chat tool — execute_tool's own dispatch (session/db
threading, validation) and split_display's profile-event short-circuit.
Merge semantics themselves are covered by test_intake.py's
ApplyProfileUpdateServiceTests; this file is the tool-call layer on top.
"""
import unittest
from datetime import datetime, timezone

from server.llm.tools import execute_tool, split_display
from server.services import intake as intake_service
from server.stores import session_store
from tests.test_sessions import UserDatabaseFixture


def _now():
    return datetime.now(timezone.utc).isoformat()


class UpdateProfileToolTests(UserDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.token = session_store.create_session(self.user_db, "tok-1", _now())["token"]
        self.major = intake_service.get_catalogs(self.catalog_db)["majors"][0]

    def _call(self, arguments, *, token="use-default"):
        return execute_tool(
            "update_profile", arguments, db_path=self.catalog_db,
            user_db_path=self.user_db, session_token=self.token if token == "use-default" else token,
        )

    def test_no_session_token_is_reported_not_crashed(self):
        result = self._call({"interests": ["Art"]}, token=None)
        self.assertEqual(result["status"], "no_session")

    def test_no_user_db_path_is_reported_not_crashed(self):
        result = execute_tool("update_profile", {"interests": ["Art"]}, db_path=self.catalog_db,
                               user_db_path=None, session_token=self.token)
        self.assertEqual(result["status"], "no_session")

    def test_no_saved_profile_yet_and_no_class_year_still_creates_one(self):
        # Every field is optional, class year included.
        result = self._call({"interests": ["Art"]})
        self.assertEqual(result["status"], "ok")
        self.assertIsNone(result["profile"]["class_year"])
        self.assertEqual(result["profile"]["interests"], ["Art"])

    def test_no_saved_profile_yet_but_a_class_year_is_given_creates_the_first_one(self):
        result = self._call({"class_year": "Sophomore", "interests": ["Art"]})
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["class_year"], "Sophomore")
        self.assertEqual(result["profile"]["interests"], ["Art"])

    def test_invalid_arguments_are_rejected_before_touching_the_database(self):
        result = self._call({"courses": [{"code": "CS 1", "status": "completed"}]})  # missing course_id
        self.assertEqual(result["status"], "invalid_arguments")

    def test_unknown_field_is_rejected(self):
        result = self._call({"gpa": "4.0"})
        self.assertEqual(result["status"], "invalid_arguments")

    def test_a_successful_update_returns_the_saved_profile(self):
        intake_service.update_profile(self.user_db, self.token, class_year="Sophomore", now=_now())
        result = self._call({"majors": [{"program": self.major, "status": "declared"}]})
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["majors"], [{"program": self.major, "status": "declared"}])

    def test_an_unrecognized_major_name_is_a_clear_error_not_a_silent_save(self):
        intake_service.update_profile(self.user_db, self.token, class_year="Sophomore", now=_now())
        result = self._call({"majors": [{"program": "Not A Real Major", "status": "declared"}]})
        self.assertEqual(result["status"], "error")


class SplitDisplayUpdateProfileTests(unittest.TestCase):
    def test_a_successful_update_goes_to_the_client_as_a_profile_event_not_to_the_model(self):
        profile = {"class_year": "Sophomore", "majors": [], "minors": [], "interests": [], "courses": []}
        summary, event = split_display("update_profile", {"status": "ok", "profile": profile})
        self.assertEqual(event, {"type": "profile", "profile": profile})
        self.assertNotIn("profile", summary)
        self.assertEqual(summary["status"], "ok")

    def test_a_failed_update_has_no_display_event(self):
        result = {"status": "error", "message": "Complete your profile before updating it."}
        summary, event = split_display("update_profile", result)
        self.assertIsNone(event)
        self.assertEqual(summary, result)


if __name__ == "__main__":
    unittest.main()
