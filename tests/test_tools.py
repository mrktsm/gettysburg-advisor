"""Real database tool dispatch and mocked Gemini round trips."""
import sqlite3
import unittest
from unittest.mock import MagicMock, patch
from google.genai import types
from server.llm.tools import execute_tool
from server.llm.gemini_client import stream_reply
from server.routes.chat import Message
from test_course_lookup import CourseDatabaseFixture


def chunk(*parts):
    return types.GenerateContentResponse(candidates=[types.Candidate(
        content=types.Content(role="model", parts=list(parts)))])


class ToolTests(CourseDatabaseFixture, unittest.TestCase):
    def test_term_names_ambiguity_and_failures(self):
        with sqlite3.connect(self.db) as con:
            con.executemany("INSERT INTO terms VALUES (?, ?, 'UGRD')", [
                ("2268", "Fall, 2026"), ("2278", "Fall, 2027"), ("2272", "Spring, 2027")])
        def lookup(query):
            return execute_tool("lookup_term", {"query": query}, db_path=self.db)
        self.assertEqual(lookup("  FALL   2026 ")["matches"], [{"term": "2268", "term_name": "Fall, 2026"}])
        self.assertEqual(lookup("Fall, 2026")["status"], "ok")
        self.assertEqual(lookup("2268")["status"], "ok")
        self.assertEqual(lookup("2027 spring")["matches"][0]["term"], "2272")
        self.assertEqual(lookup("Fall")["status"], "ambiguous")
        self.assertEqual(lookup("Fall 2030")["status"], "term_not_found")
        self.assertEqual(lookup("' OR 1=1 --")["status"], "term_not_found")
        for query in [" ", 2026, "!!!"]:
            self.assertEqual(lookup(query)["status"], "invalid_arguments")
        self.assertEqual(execute_tool("lookup_term", {"query": "Fall", "db_path": "injected"}, db_path=self.db)["status"], "invalid_arguments")
        missing = self.db.parent / "absent.db"
        self.assertEqual(execute_tool("lookup_term", {"query": "Fall"}, db_path=missing)["status"], "data_unavailable")
        self.assertFalse(missing.exists())

    def test_lookup_program_resolves_exact_catalog_names(self):
        # Reads the real data/programs/programs.json -- no database involved, so
        # self.db (a bare catalog fixture) is passed through unused, same as any
        # tool dispatched via the generic TOOLS table.
        result = execute_tool("lookup_program", {"query": "Computer Science - BA"}, db_path=self.db)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["matches"], [{"program": "Computer Science - BA", "type": "major"}])
        self.assertEqual(execute_tool("lookup_program", {"query": "Computer Science"}, db_path=self.db)["status"], "ambiguous")
        self.assertEqual(execute_tool("lookup_program", {"query": "Not A Real Program"}, db_path=self.db)["status"], "no_matches")
        self.assertEqual(execute_tool("lookup_program", {"query": "   "}, db_path=self.db)["status"], "invalid_arguments")

    def test_term_then_course_round_trip(self):
        with sqlite3.connect(self.db) as con:
            con.execute("UPDATE terms SET term_name = 'Fall, 2026' WHERE term = 'fall'")
        term_call = types.Part(function_call=types.FunctionCall(name="lookup_term", args={"query": "Fall 2026"}))
        course_call = types.Part(function_call=types.FunctionCall(name="lookup_course", args={"code": "CS 1", "term": "fall"}))
        result, history, client = self.run_stream([
            [chunk(term_call)], [chunk(course_call)], [chunk(types.Part(text="Two sections."))]])
        # A tool event is emitted before each call runs, so the UI can name what it waits on.
        self.assertEqual(result, [
            {"type": "tool", "name": "lookup_term", "arguments": {"query": "Fall 2026"}},
            {"type": "tool", "name": "lookup_course", "arguments": {"code": "CS 1", "term": "fall"}},
            "Two sections.",
        ])
        self.assertEqual(history[1][-1].parts[0].function_response.response["matches"][0]["term"], "fall")
        self.assertEqual(history[2][-1].parts[0].function_response.response["status"], "ok")
        declarations = client.models.generate_content_stream.call_args.kwargs["config"].tools[0].function_declarations
        self.assertEqual({d.name for d in declarations}, {"lookup_course", "lookup_term", "lookup_program", "search_courses", "show_courses", "show_course_card", "add_to_plan", "remove_from_plan", "search_knowledge", "update_profile", "check_schedule"})

    def test_matches_and_errors(self):
        with sqlite3.connect(self.db) as con:
            con.execute("INSERT INTO courses (course_id, code, subject, catalog_number, title) VALUES (?, ?, ?, ?, ?)",
                        ("002", "CS 1", "CS", "1", "Honors"))
        result = execute_tool("lookup_course", {"code": " cs  1 ", "term": "fall"}, db_path=self.db)
        self.assertEqual([m["course"]["course_id"] for m in result["matches"]], ["001", "002"])
        self.assertEqual(len(result["matches"][0]["sections"]), 2)
        self.assertEqual(result["matches"][1]["status"], "no_sections")
        for code, term, status in [("missing", "fall", "course_not_found"), ("CS 1", "missing", "term_not_found")]:
            self.assertEqual(execute_tool("lookup_course", {"code": code, "term": term}, db_path=self.db)["status"], status)
        with patch("server.llm.tools.get_course_details") as lookup:
            for args in [None, {}, {"code": "CS 1", "term": 123}, {"code": " ", "term": "fall"},
                         {"code": "CS 1", "term": "fall", "db_path": "injected"}]:
                self.assertEqual(execute_tool("lookup_course", args, db_path=self.db)["status"], "invalid_arguments")
            self.assertEqual(execute_tool("unknown", {}, db_path=self.db)["status"], "unknown_tool")
            lookup.assert_not_called()
        missing = self.db.parent / "missing.db"
        self.assertEqual(execute_tool("lookup_course", {"code": "CS 1", "term": "fall"}, db_path=missing)["status"], "data_unavailable")
        self.assertFalse(missing.exists())

    def run_stream(self, streams):
        client = MagicMock()
        snapshots = []
        def generate(**kwargs):
            snapshots.append(list(kwargs["contents"]))
            return iter(streams[len(snapshots) - 1])
        client.models.generate_content_stream.side_effect = generate
        with patch.dict("os.environ", {"API_KEY": "test", "MODEL": "test"}), patch("server.llm.gemini_client.Client") as factory:
            factory.return_value.__enter__.return_value = client
            result = list(stream_reply([Message(role="user", content="CS 1 in term fall")], db_path=self.db))
        return result, snapshots, client

    def test_round_trip_preserves_signature_and_parallel_calls(self):
        call = types.Part(function_call=types.FunctionCall(name="lookup_course", id="one", args={"code": "CS 1", "term": "fall"}), thought_signature=b"signature")
        other = types.Part(function_call=types.FunctionCall(name="lookup_course", id="two", args={"code": "missing", "term": "fall"}))
        result, history, client = self.run_stream([[chunk(call, other)], [chunk(types.Part(text="Two sections."))]])
        self.assertEqual(result, [
            {"type": "tool", "name": "lookup_course", "arguments": {"code": "CS 1", "term": "fall"}},
            {"type": "tool", "name": "lookup_course", "arguments": {"code": "missing", "term": "fall"}},
            "Two sections.",
        ])
        self.assertEqual(history[1][-2].parts[0].thought_signature, b"signature")
        responses = history[1][-1].parts
        self.assertEqual(responses[0].function_response.id, "one")
        self.assertEqual(len(responses[0].function_response.response["matches"][0]["sections"]), 2)
        self.assertEqual(responses[1].function_response.response["status"], "course_not_found")
        config = client.models.generate_content_stream.call_args.kwargs["config"]
        self.assertTrue(config.automatic_function_calling.disable)

    def test_general_chat_and_empty_reply(self):
        result, history, _ = self.run_stream([[chunk(types.Part(text="Hello")), chunk(types.Part(text=" there"))]])
        self.assertEqual(result, ["Hello", " there"])
        self.assertEqual(len(history), 1)
        with self.assertRaisesRegex(RuntimeError, "no reply"):
            self.run_stream([[]])

    def test_spent_budget_refuses_lookups_and_still_answers(self):
        call = types.Part(function_call=types.FunctionCall(name="lookup_course", args={"code": "CS 1", "term": "fall"}))
        with patch("server.llm.gemini_client.MAX_TOOL_CALLS", 1), patch("server.llm.gemini_client.execute_tool", return_value={"status": "ok"}) as execute:
            result, history, _ = self.run_stream([[chunk(call)], [chunk(call)], [chunk(types.Part(text="Here is what I found."))]])
        self.assertEqual(execute.call_count, 1)
        self.assertEqual(result[-1], "Here is what I found.")
        self.assertEqual(history[2][-1].parts[0].function_response.response["status"], "tool_budget_spent")

    def test_call_limit_prevents_database_access(self):
        call = types.Part(function_call=types.FunctionCall(name="lookup_course", args={"code": "CS 1", "term": "fall"}))
        with patch("server.llm.gemini_client.MAX_TOOL_CALLS", 1), patch("server.llm.gemini_client.execute_tool", return_value={"status": "ok"}) as execute:
            with self.assertRaisesRegex(RuntimeError, "limit exceeded"):
                self.run_stream([[chunk(call)]] * 5)
            self.assertEqual(execute.call_count, 1)
