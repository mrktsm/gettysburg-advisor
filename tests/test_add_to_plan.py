"""The add_to_plan tool: courses the student asks to put in their planner."""
import json
import unittest
from unittest.mock import patch

from google.genai import types

import test_tools
from server.llm import openrouter_client
from server.llm.budget import ToolBudget
from server.llm.tools import TOOL_DECLARATIONS, execute_tool, split_display
from server.services.course_cards import MAX_CARDS
from test_course_list_services import CourseListFixture
from test_openrouter import run_stream, sse, tool
from test_tools import chunk


class AddToPlanToolTests(CourseListFixture, unittest.TestCase):
    def add(self, *courses, term="fall"):
        return execute_tool("add_to_plan", {"term": term, "courses": list(courses)}, db_path=self.db)

    def test_one_course_needs_only_a_code(self):
        result = self.add({"code": "ECON 103"})
        self.assertEqual(result["status"], "ok")
        self.assertEqual([card["code"] for card in result["cards"]], ["ECON 103"])
        card = result["cards"][0]
        # Facts come from the database; with no reason given there is none to show.
        self.assertEqual((card["title"], card["term"]), ("Microeconomics", "Fall 2026"))
        self.assertNotIn("reason", card)
        self.assertTrue(card["sections"])

    def test_several_courses_keep_the_order_given(self):
        result = self.add({"code": "ECON 241"}, {"code": "ECON 103"})
        self.assertEqual([card["code"] for card in result["cards"]], ["ECON 241", "ECON 103"])

    def test_a_reason_and_tag_the_advisor_gave_are_kept(self):
        result = self.add({"code": "ECON 103", "reason": "Fits your interest.", "tag": "Gen ed"})
        card = result["cards"][0]
        self.assertEqual((card["reason"], card["tag"]), ("Fits your interest.", "Gen ed"))

    def test_the_reason_is_matched_to_its_own_course(self):
        result = self.add({"code": "ECON 103"}, {"code": "ECON 241", "reason": "Next step."})
        reasons = {card["code"]: card.get("reason") for card in result["cards"]}
        self.assertEqual(reasons, {"ECON 103": None, "ECON 241": "Next step."})

    def test_a_course_that_is_not_offered_is_reported_and_the_rest_still_added(self):
        result = self.add({"code": "ECON 103"}, {"code": "BIO 999"})
        self.assertEqual([card["code"] for card in result["cards"]], ["ECON 103"])
        self.assertEqual(result["missing"], ["BIO 999"])

    def test_nothing_to_add_is_not_ok(self):
        result = self.add({"code": "BIO 999"})
        self.assertEqual((result["status"], result["cards"]), ("no_cards", []))
        self.assertEqual(self.add({"code": "ECON 103"}, term="no-such-term")["status"], "term_not_found")

    def test_invalid_arguments(self):
        too_many = [{"code": f"CS {n}"} for n in range(1, MAX_CARDS + 2)]
        for args in ({"term": "fall", "courses": []},
                     {"term": "fall", "courses": too_many},
                     {"term": "fall", "courses": [{"code": " "}]},
                     {"term": "fall", "courses": [{"code": "CS 1", "tag": "Core"}]},
                     {"term": "fall", "courses": [{"code": "CS 1", "section": "A"}]},
                     {"term": "fall", "courses": [{"code": "CS 1"}], "db_path": "injected"}):
            with self.subTest(args=args):
                self.assertEqual(execute_tool("add_to_plan", args, db_path=self.db)["status"], "invalid_arguments")

    def test_the_student_sees_cards_and_the_model_gets_a_summary(self):
        summary, event = split_display("add_to_plan", self.add({"code": "ECON 103"}, {"code": "ECON 241"}))
        self.assertEqual(event["type"], "plan")
        self.assertEqual([card["code"] for card in event["courses"]], ["ECON 103", "ECON 241"])
        self.assertEqual(summary["added"], ["ECON 103", "ECON 241"])
        self.assertNotIn("cards", summary)
        self.assertIn("note", summary)
        # Nothing added means nothing for the client to do.
        self.assertIsNone(split_display("add_to_plan", {"status": "no_cards", "cards": []})[1])

    def test_show_courses_still_sends_a_courses_event(self):
        result = execute_tool("show_courses", {"term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits.", "eligible": True}]}, db_path=self.db)
        summary, event = split_display("show_courses", result)
        self.assertEqual(event["type"], "courses")
        self.assertEqual(summary["shown"], ["ECON 103"])
        self.assertNotIn("added", summary)


class AddToPlanBudgetAndSchemaTests(unittest.TestCase):
    def test_adding_to_the_plan_never_spends_the_lookup_budget(self):
        budget = ToolBudget(limit=1)
        self.assertTrue(all(budget.allow("add_to_plan") for _ in range(10)))
        self.assertTrue(budget.allow("lookup_course"))

    def test_the_model_is_offered_the_tool(self):
        declaration = next(item for item in TOOL_DECLARATIONS if item["name"] == "add_to_plan")
        schema = declaration["parameters_json_schema"]
        self.assertEqual(schema["required"], ["term", "courses"])
        self.assertEqual(schema["properties"]["courses"]["items"]["required"], ["code"])
        self.assertEqual(schema["properties"]["courses"]["maxItems"], MAX_CARDS)


class GeminiPlanEventTests(CourseListFixture, unittest.TestCase):
    run_stream = test_tools.ToolTests.run_stream

    def test_plan_event_follows_tool_event(self):
        call = types.Part(function_call=types.FunctionCall(name="add_to_plan", args={
            "term": "fall", "courses": [{"code": "ECON 103"}, {"code": "ECON 241"}]}))
        result, history, _ = self.run_stream([[chunk(call)], [chunk(types.Part(text="Added both."))]])
        self.assertEqual(result[0]["type"], "tool")
        self.assertEqual(result[1]["type"], "plan")
        self.assertEqual([card["code"] for card in result[1]["courses"]], ["ECON 103", "ECON 241"])
        self.assertEqual(result[2], "Added both.")
        response = history[1][-1].parts[0].function_response.response
        self.assertEqual(response["added"], ["ECON 103", "ECON 241"])
        self.assertNotIn("cards", response)


def test_openrouter_streams_plan_event(monkeypatch):
    cards = {"status": "ok", "cards": [{"code": "ECON 103"}], "missing": [], "untagged": []}
    first = sse({"tool_calls": [tool(0, "add_to_plan", json.dumps({
        "term": "fall", "courses": [{"code": "ECON 103"}]}), "add")]})
    with patch.object(openrouter_client, "execute_tool", return_value=cards):
        output, requests = run_stream(monkeypatch, [(200, first), (200, sse({"content": "Done."}))])
    assert output[1] == {"type": "plan", "courses": [{"code": "ECON 103"}]}
    assert output[2] == "Done."
    sent = json.loads(requests[1]["messages"][-1]["content"])
    assert sent["added"] == ["ECON 103"] and "cards" not in sent


class AddToPlanPromptTests(unittest.TestCase):
    def test_the_model_is_told_to_suggest_six_a_semester_and_to_show_cards(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        for rule in ("A usual semester is six courses", "suggest each course for only one semester",
                     "Never say you added a course the tool did not list", "Courses shown:"):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), " ".join(SYSTEM_INSTRUCTION.split()).lower())

    def test_the_model_is_told_to_confirm_only_what_was_added(self):
        _, event = split_display("add_to_plan", {"status": "ok", "cards": [{"code": "ECON 103"}], "missing": [], "untagged": []})
        summary, _ = split_display("add_to_plan", {"status": "ok", "cards": [{"code": "ECON 103"}], "missing": [], "untagged": []})
        self.assertEqual(event["courses"], [{"code": "ECON 103"}])
        self.assertIn("exactly the courses listed under added", summary["note"])


class ShownOnceTests(CourseListFixture, unittest.TestCase):
    """A card is shown once per reply, in any semester."""

    def show(self, shown, *codes, term="fall"):
        result = execute_tool("show_courses", {"term": term, "courses": [{"code": c, "reason": "Fits.", "eligible": True} for c in codes]}, db_path=self.db)
        return split_display("show_courses", result, shown)

    def test_a_card_already_shown_is_not_shown_again(self):
        shown = set()
        summary, event = self.show(shown, "ECON 103", "ECON 241")
        self.assertEqual([c["code"] for c in event["courses"]], ["ECON 103", "ECON 241"])
        self.assertNotIn("already_shown", summary)
        # The model asks for the same list again.
        summary, event = self.show(shown, "ECON 103", "ECON 241")
        self.assertIsNone(event)
        self.assertEqual((summary["status"], summary["already_shown"]), ("already_shown", ["ECON 103", "ECON 241"]))
        self.assertIn("Do not call show_courses again", summary["note"])

    def test_only_the_new_cards_are_shown_from_a_partly_repeated_list(self):
        shown = set()
        self.show(shown, "ECON 103")
        summary, event = self.show(shown, "ECON 103", "ECON 241")
        self.assertEqual([c["code"] for c in event["courses"]], ["ECON 241"])
        self.assertEqual((summary["shown"], summary["already_shown"]), (["ECON 241"], ["ECON 103"]))

    def test_a_course_is_not_offered_again_for_another_semester(self):
        # A prior ID can be the current term-scoped value or the legacy listing ID.
        for course_id in ("010-ECON 103-Fall 2026", "010-ECON 103"):
            _, event = self.show({course_id}, "ECON 103")
            self.assertIsNone(event)

    def test_without_a_record_every_list_is_shown_as_before(self):
        result = execute_tool("show_courses", {"term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits.", "eligible": True}]}, db_path=self.db)
        self.assertEqual(split_display("show_courses", result)[1]["type"], "courses")
        self.assertEqual(split_display("show_courses", result)[1]["type"], "courses")

    def test_adding_to_the_plan_is_not_held_back_by_what_was_shown(self):
        shown = {"010-ECON 103"}
        result = execute_tool("add_to_plan", {"term": "fall", "courses": [{"code": "ECON 103"}]}, db_path=self.db)
        _, event = split_display("add_to_plan", result, shown)
        self.assertEqual(event["type"], "plan")


class GeminiRepeatedListTests(CourseListFixture, unittest.TestCase):
    run_stream = test_tools.ToolTests.run_stream

    def test_a_list_the_model_shows_twice_reaches_the_student_once(self):
        call = lambda: types.Part(function_call=types.FunctionCall(name="show_courses", args={
            "term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits.", "eligible": True}]}))
        result, history, _ = self.run_stream([[chunk(call())], [chunk(call())], [chunk(types.Part(text="Done."))]])
        self.assertEqual([e["type"] for e in result if isinstance(e, dict)], ["tool", "courses", "tool"])
        # The second time, the model is told why nothing was shown.
        response = history[2][-1].parts[0].function_response.response
        self.assertEqual(response["status"], "already_shown")


class EmptyClosingMessageTests(CourseListFixture, unittest.TestCase):
    """After the cards are shown, a model that adds no closing words has still answered."""

    run_stream = test_tools.ToolTests.run_stream

    def show_call(self):
        return types.Part(function_call=types.FunctionCall(name="show_courses", args={
            "term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits.", "eligible": True}]}))

    def test_gemini_empty_closing_message_after_cards_is_not_an_error(self):
        result, _, _ = self.run_stream([[chunk(self.show_call())], [chunk(types.Part(text=""))]])
        self.assertEqual([e["type"] for e in result if isinstance(e, dict)], ["tool", "courses"])

    def test_gemini_still_fails_when_the_student_got_nothing(self):
        with self.assertRaises(RuntimeError):
            self.run_stream([[chunk(types.Part(text=""))]])


def test_openrouter_empty_closing_message_after_cards_is_not_an_error(monkeypatch):
    cards = {"status": "ok", "cards": [{"code": "ECON 103", "id": "010-ECON 103"}], "missing": [], "untagged": []}
    first = sse({"tool_calls": [tool(0, "show_courses", json.dumps({
        "term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits."}]}), "show")]})
    with patch.object(openrouter_client, "execute_tool", return_value=cards):
        output, _ = run_stream(monkeypatch, [(200, first), (200, sse({"content": ""}))])
    assert [item["type"] for item in output if isinstance(item, dict)] == ["tool", "courses"]


def test_openrouter_still_fails_when_the_student_got_nothing(monkeypatch):
    import pytest
    with pytest.raises(RuntimeError, match="no reply"):
        run_stream(monkeypatch, [(200, sse({"content": ""}))])


def test_openrouter_a_repeated_list_reaches_the_student_once(monkeypatch):
    cards = {"status": "ok", "cards": [{"code": "ECON 103", "id": "010-ECON 103"}], "missing": [], "untagged": []}
    call = sse({"tool_calls": [tool(0, "show_courses", json.dumps({
        "term": "fall", "courses": [{"code": "ECON 103", "reason": "Fits."}]}), "show")]})
    with patch.object(openrouter_client, "execute_tool", return_value=cards):
        output, requests = run_stream(monkeypatch, [(200, call), (200, call), (200, sse({"content": "Done."}))])
    assert [item["type"] for item in output if isinstance(item, dict)] == ["tool", "courses", "tool"]
    told = json.loads(requests[2]["messages"][-1]["content"])
    assert told["status"] == "already_shown" and told["already_shown"] == ["ECON 103"]
