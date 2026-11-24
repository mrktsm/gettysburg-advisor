"""The search_courses and show_courses tools, and the courses event in both providers."""
import json
import unittest
from unittest.mock import patch

from google.genai import types

import test_tools
from server.llm import openrouter_client
from server.llm.tools import execute_tool, split_display
from test_course_list_services import CourseListFixture
from test_openrouter import run_stream, sse, tool
from test_tools import chunk


class ShowCoursesToolTests(CourseListFixture, unittest.TestCase):
    def test_dispatch_and_split(self):
        result = execute_tool("show_courses", {"term": "fall", "courses": [
            {"code": "ECON 103", "reason": "Fits.", "tag": "Gen ed", "eligible": True}]}, db_path=self.db)
        summary, event = split_display("show_courses", result)
        self.assertEqual(event["type"], "courses")
        self.assertEqual(event["courses"][0]["code"], "ECON 103")
        self.assertEqual(summary["shown"], ["ECON 103"])
        self.assertNotIn("cards", summary)
        # Other tools, and show_courses with nothing to show, pass through untouched.
        self.assertEqual(split_display("lookup_term", {"status": "ok"}), ({"status": "ok"}, None))
        self.assertIsNone(split_display("show_courses", {"status": "no_cards", "cards": []})[1])

    def test_invalid_arguments(self):
        for args in ({"term": "fall", "courses": []},
                     {"term": "fall", "courses": [{"code": "CS 1"}]},
                     {"term": "fall", "courses": [{"code": "CS 1", "reason": "x", "tag": "Core"}]},
                     {"term": "fall", "courses": [{"code": "CS 1", "reason": " "}]},
                     {"term": "fall", "courses": [{"code": "CS 1", "reason": "x"}], "db_path": "injected"}):
            with self.subTest(args=args):
                self.assertEqual(execute_tool("show_courses", args, db_path=self.db)["status"], "invalid_arguments")
        self.assertEqual(execute_tool("search_courses", {"term": "fall"}, db_path=self.db)["status"], "invalid_arguments")
        self.assertEqual(execute_tool("search_courses", {"term": "fall", "subject": "ECON"}, db_path=self.db)["status"], "ok")


class GeminiCourseEventTests(CourseListFixture, unittest.TestCase):
    run_stream = test_tools.ToolTests.run_stream

    def test_courses_event_follows_tool_event(self):
        call = types.Part(function_call=types.FunctionCall(name="show_courses", args={
            "term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits.", "eligible": True}]}))
        result, history, _ = self.run_stream([[chunk(call)], [chunk(types.Part(text="Here you go."))]])
        self.assertEqual(result[0]["type"], "tool")
        self.assertEqual((result[1]["type"], result[1]["courses"][0]["code"]), ("courses", "ECON 103"))
        self.assertEqual(result[2], "Here you go.")
        # The model gets the summary, not the cards.
        response = history[1][-1].parts[0].function_response.response
        self.assertEqual(response["shown"], ["ECON 103"])
        self.assertNotIn("cards", response)


def test_openrouter_streams_courses_event(monkeypatch):
    cards = {"status": "ok", "cards": [{"code": "ECON 103"}], "missing": [], "untagged": []}
    first = sse({"tool_calls": [tool(0, "show_courses", json.dumps({
        "term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits."}]}), "show")]})
    with patch.object(openrouter_client, "execute_tool", return_value=cards):
        output, requests = run_stream(monkeypatch, [(200, first), (200, sse({"content": "Done."}))])
    assert output[1] == {"type": "courses", "courses": [{"code": "ECON 103"}]}
    assert output[2] == "Done."
    sent = json.loads(requests[1]["messages"][-1]["content"])
    assert sent["shown"] == ["ECON 103"] and "cards" not in sent
