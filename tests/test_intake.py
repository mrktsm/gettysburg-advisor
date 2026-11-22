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
        self.assertIsNone(profile["name"])
        self.assertEqual(profile["interests"], [])
        self.assertEqual(profile["majors"], [])
        self.assertEqual(profile["minors"], [])

    def test_incoming_student_is_a_valid_class_year(self):
        result = intake_service.update_profile(self.user_db, self.token, class_year="Incoming Student", now=_now())
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["class_year"], "Incoming Student")

    def test_name_round_trips(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(), name="Kris",
        )
        self.assertEqual(result["profile"]["name"], "Kris")

    def test_whitespace_only_name_saves_as_none(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(), name="   ",
        )
        self.assertIsNone(result["profile"]["name"])

    def test_name_is_trimmed(self):
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(), name="  Kris  ",
        )
        self.assertEqual(result["profile"]["name"], "Kris")

    def test_out_of_range_class_year_is_a_plain_error_not_an_exception(self):
        result = intake_service.update_profile(self.user_db, self.token, class_year="Not A Real Year", now=_now())
        self.assertEqual(result["status"], "error")
        self.assertIn("message", result)

    def test_no_class_year_at_all_is_a_valid_submission(self):
        # Every field is optional, class year included.
        result = intake_service.update_profile(self.user_db, self.token, now=_now())
        self.assertEqual(result["status"], "ok")
        self.assertIsNone(result["profile"]["class_year"])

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

    def test_untouched_toggle_defaults_to_declared(self):
        catalogs = intake_service.get_catalogs(self.catalog_db)
        major_name = catalogs["majors"][0]
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="First-year", now=_now(),
            majors=[{"program": major_name}],  # no status key at all
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["majors"], [{"program": major_name, "status": "declared"}])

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

    def test_stale_major_name_from_a_superseded_catalog_blocks_an_unrelated_resave(self):
        # Pins today's real fail-closed behavior as an intentional, visible
        # decision: `_program_names`/`_validate_selections` does a plain
        # `program not in allowed_names` check with no alias handling, so a
        # profile whose majors/minors were saved under a now-superseded
        # catalog name (e.g. the pre-fix buggy "Biology- BS - BS" string from
        # programs.json before spec-4-2's duplicated-suffix cleanup) rejects
        # the *next* save of anything, not just majors/minors, until the
        # stale value is replaced with a name the current catalog recognizes.
        session_store.save_profile(
            self.user_db, self.token,
            class_year="First-year", interests=[],
            majors=[{"program": "Biology- BS - BS", "status": "declared"}], minors=[],
            now=_now(),
        )
        result = intake_service.update_profile(
            self.user_db, self.token, class_year="Sophomore", now=_now(),
            majors=[{"program": "Biology- BS - BS", "status": "declared"}],  # unchanged, now stale
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "invalid")
        self.assertIn("not a recognized major", result["message"])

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


class ApplyProfileUpdateServiceTests(UserDatabaseFixture, unittest.TestCase):
    """`apply_profile_update` — the merge the `update_profile` chat tool
    (server/llm/tools.py) goes through, never writing straight to the
    student's profile itself.
    """
    def setUp(self):
        super().setUp()
        self.token = session_store.create_session(self.user_db, "tok-1", _now())["token"]
        catalogs = intake_service.get_catalogs(self.catalog_db)
        self.major_a, self.major_b = catalogs["majors"][0], catalogs["majors"][1]

    def _save_initial(self, **overrides):
        base = dict(
            class_year="Sophomore", interests=["Robotics"],
            majors=[{"program": self.major_a, "status": "declared"}],
            minors=[], courses=[{"course_id": "001", "code": "CS 1", "status": "completed"}],
        )
        base.update(overrides)
        return intake_service.update_profile(self.user_db, self.token, now=_now(), catalog_db_path=self.catalog_db, **base)

    def test_no_profile_yet_and_no_class_year_given_still_creates_one(self):
        # Every field is optional, class year included — no profile yet and no
        # class year given is a valid first save, not an error to work around.
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            majors=[{"program": self.major_a, "status": "declared"}],
        )
        self.assertEqual(result["status"], "ok")
        self.assertIsNone(result["profile"]["class_year"])
        self.assertEqual(result["profile"]["majors"], [{"program": self.major_a, "status": "declared"}])

    def test_no_profile_yet_but_a_class_year_is_given_creates_the_first_one(self):
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            class_year="Sophomore",
            majors=[{"program": self.major_a, "status": "declared"}],
            interests=["Art"],
            courses=[{"course_id": "001", "code": "CS 1", "status": "completed"}],
        )
        self.assertEqual(result["status"], "ok")
        profile = result["profile"]
        self.assertEqual(profile["class_year"], "Sophomore")
        self.assertEqual(profile["majors"], [{"program": self.major_a, "status": "declared"}])
        self.assertEqual(profile["interests"], ["Art"])
        self.assertEqual(profile["courses"], [{"course_id": "001", "code": "CS 1", "status": "completed"}])

    def test_unknown_session_passes_through_unchanged(self):
        result = intake_service.apply_profile_update(
            self.user_db, "nope", catalog_db_path=self.catalog_db, now=_now(),
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "session_not_found")

    def test_adds_a_new_major_without_touching_the_existing_one(self):
        self._save_initial()
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            majors=[{"program": self.major_b, "status": "intended"}],
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["profile"]["majors"], [
            {"program": self.major_a, "status": "declared"},
            {"program": self.major_b, "status": "intended"},
        ])

    def test_a_major_already_saved_is_not_duplicated(self):
        self._save_initial()
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            majors=[{"program": self.major_a, "status": "declared"}],
        )
        self.assertEqual(result["profile"]["majors"], [{"program": self.major_a, "status": "declared"}])

    def test_interests_are_added_and_deduped(self):
        self._save_initial()
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            interests=["Robotics", "Art"],
        )
        # Saved and re-read alphabetically (session_store.get_profile_by_token's own
        # ordering), not insertion order -- "Robotics" was already there, "Art" is new.
        self.assertEqual(sorted(result["profile"]["interests"]), ["Art", "Robotics"])

    def test_a_course_already_on_the_profile_has_its_status_updated_in_place(self):
        self._save_initial(courses=[{"course_id": "001", "code": "CS 1", "status": "current"}])
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            courses=[{"course_id": "001", "code": "CS 1", "status": "completed"}],
        )
        self.assertEqual(result["profile"]["courses"], [{"course_id": "001", "code": "CS 1", "status": "completed"}])

    def test_a_new_course_is_appended_not_replacing_existing_ones(self):
        self._save_initial()
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            courses=[{"course_id": "002", "code": "CS 2", "status": "current"}],
        )
        self.assertEqual(result["profile"]["courses"], [
            {"course_id": "001", "code": "CS 1", "status": "completed"},
            {"course_id": "002", "code": "CS 2", "status": "current"},
        ])

    def test_an_unrecognized_course_still_fails_validation(self):
        self._save_initial()
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            courses=[{"course_id": "999", "code": "CS 999", "status": "completed"}],
        )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["reason"], "invalid")

    def test_omitted_class_year_keeps_the_saved_one(self):
        self._save_initial(class_year="First-year")
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            interests=["Art"],
        )
        self.assertEqual(result["profile"]["class_year"], "First-year")

    def test_a_given_class_year_overrides_the_saved_one(self):
        self._save_initial(class_year="First-year")
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            class_year="Sophomore",
        )
        self.assertEqual(result["profile"]["class_year"], "Sophomore")

    def test_name_survives_an_ai_driven_update_unchanged(self):
        self._save_initial(name="Kris")
        result = intake_service.apply_profile_update(
            self.user_db, self.token, catalog_db_path=self.catalog_db, now=_now(),
            interests=["Art"],
        )
        self.assertEqual(result["profile"]["name"], "Kris")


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
        self.assertEqual(len(catalogs["majors"]), 52)
        self.assertEqual(len(catalogs["minors"]), 39)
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


class GetProgramMatchesServiceTests(unittest.TestCase):
    """`get_program_matches` — the `lookup_program` chat tool's own lookup,
    reading the real data/programs/programs.json (no database involved), so
    the update_profile tool never has to guess a catalog spelling.
    """
    def test_exact_name_short_circuits_even_when_it_would_otherwise_be_ambiguous(self):
        result = intake_service.get_program_matches("Computer Science - BA")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["matches"], [{"program": "Computer Science - BA", "type": "major"}])

    def test_a_bare_subject_name_is_ambiguous_between_its_tracks(self):
        result = intake_service.get_program_matches("Computer Science")
        self.assertEqual(result["status"], "ambiguous")
        self.assertIn("Computer Science - BA", {m["program"] for m in result["matches"]})
        self.assertIn("Computer Science - BS", {m["program"] for m in result["matches"]})

    def test_word_order_does_not_matter(self):
        result = intake_service.get_program_matches("Major Studies Africana")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["matches"][0]["program"], "Africana Studies Major - BA")

    def test_no_match_is_reported_not_guessed(self):
        result = intake_service.get_program_matches("Underwater Basket Weaving")
        self.assertEqual(result["status"], "no_matches")
        self.assertEqual(result["matches"], [])

    def test_blank_query_is_a_value_error(self):
        with self.assertRaises(ValueError):
            intake_service.get_program_matches("   ")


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
        self.assertEqual(len(body["majors"]), 52)
        self.assertEqual(len(body["minors"]), 39)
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

    def test_post_profile_with_a_name_saves_and_resumes_on_refresh(self):
        headers = self._headers()
        self.client.post("/intake/profile", json={"class_year": "First-year", "name": "Kris"}, headers=headers)

        response = self.client.get("/intake/profile", headers=headers)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["profile"]["name"], "Kris")

    def test_post_profile_without_a_name_saves_name_as_null(self):
        headers = self._headers()
        response = self.client.post("/intake/profile", json={"class_year": "First-year"}, headers=headers)
        self.assertIsNone(response.json()["profile"]["name"])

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
            "/intake/profile", json={"class_year": "Not A Real Year"}, headers=self._headers(),
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["status"], "error")

    def test_post_profile_with_no_class_year_at_all_is_ok(self):
        # Every field is optional now, class year included.
        response = self.client.post("/intake/profile", json={}, headers=self._headers())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertIsNone(response.json()["profile"]["class_year"])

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


class IntakeSubmitIgnoresEmailTests(UserDatabaseFixture, unittest.TestCase):
    """`POST /intake/profile` never sends or triggers an export email itself
    — that's always the separate `POST /intake/export-email` (below). An
    `email` key in the request body (e.g. a stale client) is simply an
    unrecognized extra field, ignored like any other.
    """
    def setUp(self):
        super().setUp()
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.token = self.client.post("/sessions").json()["token"]

    def test_an_email_key_in_the_submit_body_is_ignored_and_never_sends(self):
        with patch("server.routes.intake.smtp_settings") as mock_settings, \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/profile",
                json={"class_year": "First-year", "email": "student@gettysburg.edu"},
                headers={"X-Session-Id": self.token},
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertNotIn("email_status", body)
        mock_settings.assert_not_called()
        mock_send.assert_not_called()


class ExportEmailRouteTests(UserDatabaseFixture, unittest.TestCase):
    """`POST /intake/export-email` (spec follow-up to 1.6): a separate,
    explicit action independent of saving. Both `server.config.smtp_settings`
    and `server.services.email.send_intake_export` are mocked at the route's
    own import names — no real network call anywhere in this class.
    """
    def setUp(self):
        super().setUp()
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.token = self.client.post("/sessions").json()["token"]

    def _headers(self):
        return {"X-Session-Id": self.token}

    def _save_a_profile(self, class_year="First-year"):
        return self.client.post("/intake/profile", json={"class_year": class_year}, headers=self._headers()).json()

    def test_non_gettysburg_domain_is_422_and_never_sends(self):
        with patch("server.routes.intake.smtp_settings") as mock_settings, \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/export-email", json={"email": "student@gmail.com"}, headers=self._headers(),
            )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["status"], "error")
        mock_settings.assert_not_called()
        mock_send.assert_not_called()

    def test_blank_email_is_422(self):
        response = self.client.post("/intake/export-email", json={"email": "   "}, headers=self._headers())
        self.assertEqual(response.status_code, 422)

    def test_no_profile_saved_yet_is_422(self):
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/export-email", json={"email": "student@gettysburg.edu"}, headers=self._headers(),
            )
        self.assertEqual(response.status_code, 422)
        mock_send.assert_not_called()

    def test_valid_send_after_a_save_reports_sent(self):
        saved = self._save_a_profile("Sophomore")
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/export-email", json={"email": "student@gettysburg.edu"}, headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["email_status"], "sent")
        mock_send.assert_called_once()
        # The export payload is the currently-saved profile, re-read server
        # side -- never a raw client payload -- plus the address itself.
        config, to_address, export_payload = mock_send.call_args[0]
        self.assertEqual(to_address, "student@gettysburg.edu")
        self.assertEqual(export_payload, {
            "email": "student@gettysburg.edu",
            "name": saved["profile"]["name"],
            "class_year": saved["profile"]["class_year"],
            "interests": saved["profile"]["interests"],
            "majors": saved["profile"]["majors"],
            "minors": saved["profile"]["minors"],
            "courses": saved["profile"]["courses"],
        })
        self.assertIsNone(mock_send.call_args.kwargs.get("summary_pdf_bytes"))  # AD-17's stub stays None

    def test_smtp_not_configured_is_failed_not_a_500(self):
        self._save_a_profile()
        with patch("server.routes.intake.smtp_settings", return_value=None), \
             patch("server.routes.intake.send_intake_export") as mock_send:
            response = self.client.post(
                "/intake/export-email", json={"email": "student@gettysburg.edu"}, headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["email_status"], "failed")
        self.assertIn("email_message", body)
        mock_send.assert_not_called()

    def test_send_failure_is_reported_without_leaking_the_raw_exception(self):
        self._save_a_profile()
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch(
                 "server.routes.intake.send_intake_export",
                 side_effect=OSError("[Errno 111] Connection refused: smtp.example.com"),
             ):
            response = self.client.post(
                "/intake/export-email", json={"email": "student@gettysburg.edu"}, headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["email_status"], "failed")
        self.assertNotIn("Connection refused", json.dumps(body))
        self.assertNotIn("Errno", json.dumps(body))

    def test_can_be_called_again_later_e_g_from_profile_panel(self):
        self._save_a_profile()
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_intake_export") as mock_send:
            first = self.client.post(
                "/intake/export-email", json={"email": "student@gettysburg.edu"}, headers=self._headers(),
            )
            second = self.client.post(
                "/intake/export-email", json={"email": "student@gettysburg.edu"}, headers=self._headers(),
            )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(mock_send.call_count, 2)

    def test_changing_the_address_between_calls_sends_to_the_new_one_not_the_old(self):
        """The route is stateless per request -- nothing server-side caches
        or reuses a previously-used address. This is what the ProfilePanel
        "change the email, send again" case actually depends on; the client
        side of that (deriving the request body fresh from current input
        state every render) is a plain controlled input with no memoized
        closure, verified by direct code reading rather than a test, since
        this repo has no frontend test runner.
        """
        self._save_a_profile()
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_intake_export") as mock_send:
            self.client.post(
                "/intake/export-email", json={"email": "first@gettysburg.edu"}, headers=self._headers(),
            )
            self.client.post(
                "/intake/export-email", json={"email": "second@gettysburg.edu"}, headers=self._headers(),
            )
        self.assertEqual(mock_send.call_count, 2)
        first_call_to_address = mock_send.call_args_list[0][0][1]
        second_call_to_address = mock_send.call_args_list[1][0][1]
        self.assertEqual(first_call_to_address, "first@gettysburg.edu")
        self.assertEqual(second_call_to_address, "second@gettysburg.edu")


class SendPlanPdfRouteTests(UserDatabaseFixture, unittest.TestCase):
    """`POST /intake/send-plan-pdf`: the "Send to Email" button beside
    "Download PDF" on the plan summary preview. No session or saved
    profile required -- the PDF itself comes from the request, built
    client-side. `smtp_settings`/`send_plan_pdf` are mocked at the route's
    own import names, so no real network call anywhere in this class.
    """
    def setUp(self):
        super().setUp()
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def _post(self, email):
        return self.client.post(
            "/intake/send-plan-pdf",
            data={"email": email},
            files={"pdf": ("plan.pdf", b"%PDF-1.4 fake", "application/pdf")},
        )

    def test_non_gettysburg_domain_is_422_and_never_sends(self):
        with patch("server.routes.intake.smtp_settings") as mock_settings, \
             patch("server.routes.intake.send_plan_pdf") as mock_send:
            response = self._post("student@gmail.com")
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["status"], "error")
        mock_settings.assert_not_called()
        mock_send.assert_not_called()

    def test_blank_email_is_422(self):
        response = self.client.post(
            "/intake/send-plan-pdf",
            data={"email": "   "},
            files={"pdf": ("plan.pdf", b"%PDF-1.4 fake", "application/pdf")},
        )
        self.assertEqual(response.status_code, 422)

    def test_empty_file_is_422(self):
        response = self.client.post(
            "/intake/send-plan-pdf",
            data={"email": "student@gettysburg.edu"},
            files={"pdf": ("plan.pdf", b"", "application/pdf")},
        )
        self.assertEqual(response.status_code, 422)

    def test_valid_send_reports_sent(self):
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_plan_pdf") as mock_send:
            response = self._post("student@gettysburg.edu")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["email_status"], "sent")
        mock_send.assert_called_once()
        config, to_address, pdf_bytes, filename = mock_send.call_args[0]
        self.assertEqual(to_address, "student@gettysburg.edu")
        self.assertEqual(pdf_bytes, b"%PDF-1.4 fake")
        self.assertEqual(filename, "plan.pdf")

    def test_smtp_not_configured_is_failed_not_a_500(self):
        with patch("server.routes.intake.smtp_settings", return_value=None), \
             patch("server.routes.intake.send_plan_pdf") as mock_send:
            response = self._post("student@gettysburg.edu")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["email_status"], "failed")
        self.assertIn("email_message", body)
        mock_send.assert_not_called()

    def test_send_failure_is_reported_without_leaking_the_raw_exception(self):
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch(
                 "server.routes.intake.send_plan_pdf",
                 side_effect=OSError("[Errno 111] Connection refused: smtp.example.com"),
             ):
            response = self._post("student@gettysburg.edu")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["email_status"], "failed")
        self.assertNotIn("Connection refused", json.dumps(body))
        self.assertNotIn("Errno", json.dumps(body))

    def test_include_profile_without_a_session_falls_back_to_pdf_only(self):
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_plan_pdf") as mock_pdf, \
             patch("server.routes.intake.send_intake_export") as mock_export:
            response = self.client.post(
                "/intake/send-plan-pdf",
                data={"email": "student@gettysburg.edu", "include_profile": "true"},
                files={"pdf": ("plan.pdf", b"%PDF-1.4 fake", "application/pdf")},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["email_status"], "sent")
        mock_pdf.assert_called_once()
        mock_export.assert_not_called()

    def test_include_profile_with_no_saved_profile_falls_back_to_pdf_only(self):
        token = self.client.post("/sessions").json()["token"]
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_plan_pdf") as mock_pdf, \
             patch("server.routes.intake.send_intake_export") as mock_export:
            response = self.client.post(
                "/intake/send-plan-pdf",
                data={"email": "student@gettysburg.edu", "include_profile": "true"},
                files={"pdf": ("plan.pdf", b"%PDF-1.4 fake", "application/pdf")},
                headers={"X-Session-Id": token},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["email_status"], "sent")
        mock_pdf.assert_called_once()
        mock_export.assert_not_called()

    def test_include_profile_with_a_saved_profile_attaches_the_pdf_to_the_export(self):
        token = self.client.post("/sessions").json()["token"]
        self.client.post("/intake/profile", json={"class_year": "Sophomore"}, headers={"X-Session-Id": token})
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_plan_pdf") as mock_pdf, \
             patch("server.routes.intake.send_intake_export") as mock_export:
            response = self.client.post(
                "/intake/send-plan-pdf",
                data={"email": "student@gettysburg.edu", "include_profile": "true"},
                files={"pdf": ("plan.pdf", b"%PDF-1.4 fake", "application/pdf")},
                headers={"X-Session-Id": token},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["email_status"], "sent")
        mock_pdf.assert_not_called()
        mock_export.assert_called_once()
        config, to_address, export_payload = mock_export.call_args[0]
        self.assertEqual(to_address, "student@gettysburg.edu")
        self.assertEqual(export_payload["class_year"], "Sophomore")
        self.assertEqual(mock_export.call_args.kwargs.get("summary_pdf_bytes"), b"%PDF-1.4 fake")

    def test_include_profile_false_never_reads_the_session(self):
        token = self.client.post("/sessions").json()["token"]
        self.client.post("/intake/profile", json={"class_year": "Sophomore"}, headers={"X-Session-Id": token})
        with patch("server.routes.intake.smtp_settings", return_value={"host": "smtp.example.com"}), \
             patch("server.routes.intake.send_plan_pdf") as mock_pdf, \
             patch("server.routes.intake.send_intake_export") as mock_export:
            response = self.client.post(
                "/intake/send-plan-pdf",
                data={"email": "student@gettysburg.edu"},
                files={"pdf": ("plan.pdf", b"%PDF-1.4 fake", "application/pdf")},
                headers={"X-Session-Id": token},
            )
        self.assertEqual(response.status_code, 200)
        mock_pdf.assert_called_once()
        mock_export.assert_not_called()


if __name__ == "__main__":
    unittest.main()
