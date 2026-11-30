"""Real planner edits against a temporary catalog; no provider credentials needed."""
import copy
import json
import sqlite3
import unittest
from unittest.mock import MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient
from google.genai import types
from pydantic import ValidationError

from server.app import create_app
from server.llm import gemini_client, openrouter_client
from server.llm.tools import execute_tool, split_display
from server.routes.chat import Message
from server.services.planner import PlannerSession, PlannerState
from test_course_list_services import CourseListFixture
from test_openrouter import sse, tool
from test_tools import chunk


class PlannerTests(CourseListFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.initial = PlannerState(revision=3, entries=[], term=None, open=False)
        self.planner = PlannerSession(self.initial)

    def call(self, name, **arguments):
        return execute_tool(name, arguments, db_path=self.db, planner=self.planner)

    def add(self, code="ECON 103", **arguments):
        return self.call("add_to_plan", code=code, term="fall", **arguments)

    def test_edits_emit_versioned_receipts_and_keep_one_shared_plan(self):
        result = self.add()
        summary, event = split_display("add_to_plan", result)
        self.assertEqual((event["baseRevision"], event["planner"]["revision"]), (3, 4))
        self.assertNotIn("_display", summary)
        self.assertEqual(event["planner"]["entries"][0]["section"], "B")
        self.assertEqual(self.initial.entries, [])  # Request state is copied, never global.
        course_id = self.planner.state.entries[0].course.id
        self.assertIn("Fall 2026", course_id)
        self.call("move_in_plan", course_id=course_id, slot="alternative")
        self.assertEqual(self.call("get_plan")["entries"][0]["slot"], "alternative")
        self.call("choose_plan_section", course_id=course_id, section="A")
        self.assertEqual(self.planner.state.entries[0].section, "A")
        self.call("show_plan", term="Fall 2026")
        self.assertTrue(self.planner.state.open)
        hidden = self.call("hide_plan")
        self.assertFalse(hidden["_display"]["announce"])
        self.assertFalse(self.planner.state.open)
        result = self.call("show_plan_course", course_id=course_id)
        self.assertEqual(result["_display"]["focusId"], course_id)
        self.assertTrue(self.planner.state.open)
        self.call("remove_from_plan", course_id=course_id)
        self.assertEqual(self.planner.state.entries, [])
        self.assertIsNone(self.planner.state.term)

    def test_invalid_or_noop_edits_do_not_mutate_or_emit_receipts(self):
        self.add()
        course_id = self.planner.state.entries[0].course.id
        before = self.planner.state.model_dump()
        calls = [
            ("add_to_plan", {"code": "ECON 103", "term": "fall"}),
            ("move_in_plan", {"course_id": course_id, "slot": "week"}),
            ("move_in_plan", {"course_id": course_id, "slot": "typo"}),
            ("remove_from_plan", {"course_id": "made-up"}),
            ("choose_plan_section", {"course_id": course_id, "section": "missing"}),
            ("choose_plan_section", {"course_id": course_id, "section": "B"}),
            ("show_plan", {"term": "Fall 2099"}),
            ("get_plan", {"db_path": "injected"}),
            ("add_to_plan", {"code": "CS 999", "term": "fall"}),
        ]
        for name, arguments in calls:
            result = self.call(name, **arguments)
            self.assertNotEqual(result["status"], "ok", (name, arguments))
            self.assertNotIn("_display", result)
            self.assertEqual(self.planner.state.model_dump(), before)
        unavailable = execute_tool("get_plan", {}, db_path=self.db)
        self.assertEqual(unavailable["status"], "planner_unavailable")

    def test_same_course_in_two_terms_has_independent_ids(self):
        self.add("CS 1")
        self.call("add_to_plan", code="CS 1", term="spring")
        fall, spring = self.planner.state.entries
        self.assertNotEqual(fall.course.id, spring.course.id)
        self.call("move_in_plan", course_id=fall.course.id, slot="alternative")
        self.assertEqual(self.planner.find(spring.course.id).slot, "week")
        self.call("remove_from_plan", course_id=fall.course.id)
        self.assertEqual([e.course.id for e in self.planner.state.entries], [spring.course.id])

    def test_ambiguous_listings_require_a_choice(self):
        with sqlite3.connect(self.db) as con:
            con.executescript("""
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('999', 'CS 1', 'CS', '1', 'Honors');
                INSERT INTO sections (term, class_number, course_id, course_code, section)
                VALUES ('fall', 99, '999', 'CS 1', 'H');
            """)
        result = self.add("CS 1")
        self.assertEqual(result["status"], "ambiguous")
        self.assertEqual(len(result["matches"]), 2)
        self.assertFalse(self.planner.state.entries)
        chosen = next(match["id"] for match in result["matches"] if match["title"] != "Honors")
        self.assertEqual(self.add("CS 1", course_id=chosen)["status"], "ok")
        self.assertEqual(self.planner.state.entries[0].course.id, chosen)
        self.assertEqual(self.add("CS 1", course_id="wrong")["status"], "listing_not_found")
        self.assertEqual(self.add("CS 1", course_id="999")["status"], "ok")
        self.assertEqual(self.planner.state.entries[-1].course.id, "999-CS 1-Fall 2026")

    def test_default_capacity_and_explicit_destinations(self):
        # Distinct existing courses occupy the week; adding a fifth defaults to alternatives.
        self.add("CS 1")
        seed = self.planner.state.entries[0]
        for i in range(3):
            extra = seed.model_copy(deep=True)
            extra.course.id = f"other-{i}"
            self.planner.state.entries.append(extra)
        self.add()
        added = self.planner.state.entries[-1]
        self.assertEqual(added.slot, "alternative")
        self.call("move_in_plan", course_id=added.course.id, slot="week")
        self.assertEqual(sum(e.slot == "week" for e in self.planner.state.entries), 5)

    def test_conflicts_and_section_selection_match_the_calendar(self):
        self.add("CS 1", section="A")
        busy = self.planner.state.entries[0]
        busy.course.sections[0].schedule = "Mon / Wed · 11:30 AM–12:20 PM; Fri · 9:00–9:50 AM"
        result = self.add(section="B")
        self.assertEqual(result["conflicts_with"], [busy.course.id])
        econ = self.planner.state.entries[-1]
        self.call("move_in_plan", course_id=econ.course.id, slot="alternative")
        self.assertEqual(self.call("get_plan")["entries"][0]["conflicts_with"], [])
        self.call("remove_from_plan", course_id=econ.course.id)
        self.add()  # A has no listed meeting time, so the first compatible section is A.
        self.assertEqual(self.planner.state.entries[-1].section, "A")

    def test_http_contract_passes_snapshot_and_streams_real_edit(self):
        self.add()
        state = self.planner.state.model_dump(exclude_none=True)
        course_id = self.planner.state.entries[0].course.id
        def reply(messages, *, planner, db_path, **_):
            self.assertEqual(planner.view()["revision"], state["revision"])
            args = {"course_id": course_id, "slot": "alternative"}
            yield {"type": "tool", "name": "move_in_plan", "arguments": args}
            result = execute_tool("move_in_plan", args, planner=planner, db_path=db_path)
            yield split_display("move_in_plan", result)[1]
            yield "Kept it as a backup."
        with patch("server.services.chat.stream_reply", side_effect=reply), TestClient(create_app(db_path=self.db)) as client:
            response = client.post("/chat", json={"messages": [{"role": "user", "content": "Make it a backup"}], "planner": state})
        events = [json.loads(line) for line in response.text.splitlines()]
        self.assertEqual([e["type"] for e in events], ["tool", "planner", "text"])
        self.assertEqual(events[1]["planner"]["entries"][0]["slot"], "alternative")

    def test_both_provider_loops_share_state_and_emit_confirmations(self):
        self.add()
        course_id = self.planner.state.entries[0].course.id
        args = {"course_id": course_id, "slot": "alternative"}
        replies = [
            sse({"tool_calls": [tool(0, "move_in_plan", json.dumps(args), "move")]}),
            sse({"tool_calls": [tool(0, "get_plan", "{}", "read")]}),
            sse({"content": "Saved as a backup."}),
        ]
        requests = []
        def handle(request):
            requests.append(json.loads(request.content))
            return httpx.Response(200, text=replies[len(requests) - 1])
        session = PlannerSession(self.planner.state)
        with patch.dict("os.environ", {"OPENROUTER_API_KEY": "test"}), patch.object(openrouter_client.httpx, "Client", return_value=httpx.Client(transport=httpx.MockTransport(handle))):
            events = list(openrouter_client.stream_reply([Message(role="user", content="Make it a backup")], db_path=self.db, planner=session))
        self.assertEqual([e["type"] for e in events if isinstance(e, dict)], ["tool", "planner", "tool"])
        self.assertEqual(json.loads(requests[2]["messages"][-1]["content"])["entries"][0]["slot"], "alternative")
        self.assertNotIn("_display", requests[1]["messages"][-1]["content"])

        client = MagicMock()
        client.models.generate_content_stream.side_effect = [
            iter([chunk(types.Part(function_call=types.FunctionCall(name="move_in_plan", args=args)))]),
            iter([chunk(types.Part(text="Saved as a backup."))]),
        ]
        session = PlannerSession(self.planner.state)
        with patch.dict("os.environ", {"API_KEY": "test", "MODEL": "test"}), patch.object(gemini_client, "Client") as factory:
            factory.return_value.__enter__.return_value = client
            events = list(gemini_client.stream_reply([Message(role="user", content="Make it a backup")], db_path=self.db, planner=session))
        self.assertEqual([e["type"] for e in events if isinstance(e, dict)], ["tool", "planner"])
        self.assertEqual(session.state.entries[0].slot, "alternative")


@pytest.mark.parametrize("change", [
    {"revision": True}, {"revision": -1}, {"open": "yes"}, {"entries": [{}]}, {"extra": "no"},
])
def test_invalid_snapshots_rejected_before_generation(change):
    state = {"revision": 0, "entries": [], "term": None, "open": False, **change}
    with patch("server.services.chat.stream_reply") as reply, TestClient(create_app()) as client:
        assert client.post("/chat", json={"messages": [{"role": "user", "content": "Edit my plan"}], "planner": state}).status_code == 422
        reply.assert_not_called()


def test_snapshot_rejects_duplicate_ids_and_unknown_sections():
    course = {"id": "one", "code": "CS 1", "title": "Example", "term": "Fall 2026", "credits": 1,
              "summary": "", "description": "", "prerequisites": "", "sections": []}
    entry = {"course": course, "section": "", "slot": "week"}
    with pytest.raises(ValidationError):
        PlannerState(revision=0, entries=[entry, copy.deepcopy(entry)])
    with pytest.raises(ValidationError):
        PlannerState(revision=0, entries=[{**entry, "section": "not-listed"}])
