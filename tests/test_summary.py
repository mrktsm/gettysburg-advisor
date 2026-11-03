"""Summary service and endpoint checks: no provider credentials, real schema, temporary database."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from server.app import create_app
from server.llm.summary_client import (CourseMention, Extraction, StudentReported,
                                       SummaryError, Topic, _parse)
from server.routes.chat import Message
from server.services.summary import TOO_LITTLE, TooLittleContent, build_summary
from test_course_lookup import CourseDatabaseFixture


def chat(students=2, replies=2):
    messages = []
    for index in range(max(students, replies)):
        if index < students:
            messages.append({"role": "user", "content": f"question {index}"})
        if index < replies:
            messages.append({"role": "assistant", "content": f"answer {index}"})
    return messages


def extraction(**changes):
    values = dict(
        overview="Wants to plan the fall.",
        student_reported=StudentReported(majors=["Computer Science"], completed_courses=["CS 1"]),
        courses=[CourseMention(code="cs  1", term="Fall", status="planning", why="Fits their interest.")],
        topics=[Topic(title="Minor", summary="Five courses are needed.", source="assistant")],
        open_questions=["When does CS 9 run?"])
    values.update(changes)
    return Extraction(**values)


class SummaryServiceTests(CourseDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        patcher = patch.dict(os.environ, {"SUMMARY_SAVE_JSON": "0"})
        patcher.start()
        self.addCleanup(patcher.stop)

    def build(self, result=None, messages=None):
        messages = [Message(**m) for m in (chat() if messages is None else messages)]
        return build_summary(messages, db_path=self.db, extract=lambda _: result or extraction())

    def test_course_facts_come_from_the_database(self):
        summary = self.build()
        self.assertEqual(summary["courses"], [{
            "code": "CS 1", "title": "Example", "term": "Fall", "offered_that_term": True,
            "prerequisites": "No prerequisite information is listed. Confirm requirements with the department.",
            "status": "planning", "why": "Fits their interest."}])
        self.assertEqual(summary["overview"], "Wants to plan the fall.")
        self.assertEqual(summary["topics"], [
            {"title": "Minor", "summary": "Five courses are needed.", "source": "assistant"}])
        self.assertEqual(summary["student_reported"]["majors"], ["Computer Science"])
        self.assertEqual(summary["open_questions"], ["When does CS 9 run?"])
        self.assertTrue(summary["notes"])

    def test_invented_course_is_reported_not_shown(self):
        mentions = [CourseMention(code="CS 999", term="Fall"), CourseMention(code="CS 999")]
        summary = self.build(extraction(courses=mentions))
        self.assertEqual(summary["courses"], [])
        self.assertEqual(summary["courses_not_in_catalog"], ["CS 999"])

    def test_course_without_a_term_uses_the_catalog(self):
        summary = self.build(extraction(courses=[CourseMention(code="CS 2", term="Fall 2030")]))
        course = summary["courses"][0]
        self.assertEqual((course["title"], course["term"], course["offered_that_term"]),
                         ("Other listing", None, None))

    def test_course_not_offered_in_the_named_term(self):
        summary = self.build(extraction(courses=[CourseMention(code="CS 1", term="Empty")]))
        self.assertIs(summary["courses"][0]["offered_that_term"], False)

    def test_completed_courses_are_matched_to_the_catalog(self):
        reported = StudentReported(completed_courses=["cs 1", "CS 999", "Intro to Basket Weaving", "CS 999"])
        summary = self.build(extraction(student_reported=reported))
        self.assertEqual(summary["completed_not_matched"], ["CS 999", "Intro to Basket Weaving"])
        self.assertEqual(self.build()["completed_not_matched"], [])

    def test_unknown_labels_from_the_model_are_tolerated(self):
        parsed = _parse(json.dumps({
            "courses": [{"code": "CS 1", "status": "maybe someday"}],
            "topics": [{"title": "Abroad", "summary": "Interested.", "source": "nobody"}]}))
        self.assertEqual(parsed.courses[0].status, "mentioned")
        self.assertEqual(parsed.topics[0].source, "both")

    def test_repeated_course_is_listed_once(self):
        mentions = [CourseMention(code="CS 1", term="Fall"), CourseMention(code="CS 1", term="Fall")]
        self.assertEqual(len(self.build(extraction(courses=mentions))["courses"]), 1)

    def test_short_chats_are_not_summarized(self):
        for students, replies in [(1, 1), (2, 1), (1, 2), (0, 0)]:
            with self.subTest(students=students, replies=replies):
                with self.assertRaises(TooLittleContent):
                    self.build(messages=chat(students, replies))

    def test_saved_json_for_testing(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(
                os.environ, {"SUMMARY_SAVE_JSON": "1", "SUMMARY_DUMP_DIR": directory}):
            summary = self.build()
            saved = list(Path(directory).glob("summary-*.json"))
            self.assertEqual(len(saved), 1)
            self.assertEqual(json.loads(saved[0].read_text()), summary)

    def test_invalid_model_output(self):
        for text in ["not json", "[]", '{"courses": "CS 1"}']:
            with self.subTest(text=text), self.assertRaises(SummaryError):
                _parse(text)


class SummaryEndpointTests(CourseDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        patcher = patch.dict(os.environ, {"SUMMARY_SAVE_JSON": "0"})
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = TestClient(create_app(self.db))

    def post(self, messages):
        return self.client.post("/summary", json={"messages": messages})

    def test_summary_response(self):
        with patch("server.services.summary.extract_summary", return_value=extraction()):
            response = self.post(chat())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["courses"][0]["title"], "Example")

    def test_too_little_content_never_calls_the_model(self):
        with patch("server.services.summary.extract_summary") as extract:
            response = self.post(chat(1, 1))
        self.assertEqual((response.status_code, response.json()["detail"]), (422, TOO_LITTLE))
        extract.assert_not_called()

    def test_invalid_requests(self):
        for messages in [[], [{"role": "system", "content": "x"}], [{"role": "user", "content": " "}],
                         [{"role": "user", "content": "x" * 16000}] * 5]:
            with self.subTest(messages=messages[:1]):
                self.assertEqual(self.post(messages).status_code, 422)

    def test_provider_failure_is_generic(self):
        with patch("server.services.summary.extract_summary", side_effect=RuntimeError("secret detail")):
            response = self.post(chat())
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("secret detail", response.text)


if __name__ == "__main__":
    unittest.main()
