"""HTTP recovery and edit branches through the real OpenRouter adapter and course tools.

Only OpenRouter's network responses are simulated. The API, checkpoints, provider
selection, streamed tool-call parsing, and SQLite-backed card building run normally.
"""
import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from server.app import create_app
from server.llm import openrouter_client
from test_course_list_services import CourseListFixture
from test_openrouter import sse, tool


SIGNATURE = {"type": "reasoning.encrypted", "data": "opaque-signature", "index": 0}


def show(code, call_id):
    return sse({"reasoning_details": [SIGNATURE], "tool_calls": [
        tool(0, "show_courses", json.dumps({
            "term": "fall", "courses": [{"code": code, "reason": "Fits your request."}],
        }), call_id),
    ]})


def events(response):
    assert response.status_code == 200
    result = [json.loads(line) for line in response.text.splitlines()]
    assert not any(event["type"] == "error" for event in result)
    return result


def checkpoint(result):
    return next(event["context_id"] for event in result if event["type"] == "context")


def card_codes(result):
    return [card["code"] for event in result if event["type"] == "courses" for card in event["courses"]]


class OpenRouterRecoveryTests(CourseListFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        env = patch.dict(os.environ, {
            "LLM_PROVIDER": "openrouter", "OPENROUTER_API_KEY": "test-key",
            "OPENROUTER_MODEL": "test/model",
        })
        env.start()
        self.addCleanup(env.stop)

    def transport(self, replies):
        """Use a fresh HTTP client per chat request, as the provider does in production."""
        requests = []

        def handle(request):
            self.assertEqual(str(request.url), openrouter_client.CHAT_URL)
            self.assertEqual(request.headers["Authorization"], "Bearer test-key")
            payload = json.loads(request.content)
            self.assertEqual(payload["model"], "test/model")
            self.assertIn("show_courses", [item["function"]["name"] for item in payload["tools"]])
            requests.append(payload)
            return httpx.Response(200, text=replies[len(requests) - 1])

        client_type = httpx.Client
        return requests, patch.object(openrouter_client.httpx, "Client", side_effect=lambda **kwargs:
            client_type(transport=httpx.MockTransport(handle), **kwargs))

    def test_expired_checkpoint_recovers_cards_and_continues_native_history(self):
        metadata = '<display_history>\n' + json.dumps({"courses_shown": [
            {"code": "CS 1", "title": "Earlier course", "term": "Fall 2026"},
        ]}) + '\n</display_history>'
        history = [
            {"role": "user", "content": "Recommend a course for Fall 2026"},
            {"role": "assistant", "content": metadata},
            {"role": "user", "content": "Instead, recommend an economics course"},
        ]
        requests, transport = self.transport([
            show("ECON 103", "recovered-show"),
            sse({"content": "Here is an economics course."}),
            sse({"content": "The listed instructor is M. Zazworsky."}),
        ])
        app = create_app(db_path=self.db)
        with TestClient(app) as client, transport, patch.object(
            openrouter_client, "execute_tool", wraps=openrouter_client.execute_tool,
        ) as execute:
            expired = client.post("/chat", json={
                "conversation_id": "recovery", "context_id": str(uuid4()), "messages": [history[-1]],
            })
            self.assertEqual(expired.status_code, 409)
            self.assertEqual(requests, [])

            recovered = events(client.post("/chat", json={"conversation_id": "recovery", "messages": history}))
            self.assertEqual(card_codes(recovered), ["ECON 103"])
            card = next(event["courses"][0] for event in recovered if event["type"] == "courses")
            self.assertEqual(card["title"], "Microeconomics")
            self.assertTrue(card["sections"])
            self.assertEqual(requests[0]["messages"][1:], history)
            self.assertEqual(execute.call_args.args[0], "show_courses")

            # A new checkpoint restores tool results/signatures rather than resending UI summaries.
            followup = events(client.post("/chat", json={
                "conversation_id": "recovery", "context_id": checkpoint(recovered),
                "messages": [{"role": "user", "content": "Who teaches it?"}],
            }))
            self.assertTrue(checkpoint(followup))
            execute.assert_called_once()  # Recovery never adds anything to the planner.

        restored = requests[2]["messages"]
        self.assertEqual(sum(m.get("content") == metadata for m in restored), 1)
        assistant = next(m for m in restored if m.get("tool_calls"))
        self.assertEqual(assistant["reasoning_details"], [SIGNATURE])
        result = json.loads(next(m["content"] for m in restored if m["role"] == "tool"))
        self.assertEqual(result["shown"], ["ECON 103"])
        self.assertNotIn("cards", result)
        self.assertIn("retrieved_at", result)
        self.assertEqual(restored[-1]["content"], "Who teaches it?")

    def test_edited_question_branches_from_the_preceding_openrouter_checkpoint(self):
        requests, transport = self.transport([
            show("ECON 103", "first-show"), sse({"content": "First selection."}),
            show("ECON 241", "discarded-show"), sse({"content": "Discarded selection."}),
            show("ECON 103", "edited-show"), sse({"content": "Revised selection."}),
        ])
        with TestClient(create_app(db_path=self.db)) as client, transport:
            def send(text, token=None):
                return events(client.post("/chat", json={
                    "conversation_id": "editing", **({"context_id": token} if token else {}),
                    "messages": [{"role": "user", "content": text}],
                }))

            first = send("Recommend introductory economics")
            original = send("Now recommend statistics", checkpoint(first))
            self.assertEqual(card_codes(original), ["ECON 241"])
            revised = send("Keep the introductory economics selection instead", checkpoint(first))
            self.assertEqual(card_codes(revised), ["ECON 103"])
            self.assertNotEqual(checkpoint(original), checkpoint(revised))

        branch = requests[4]["messages"]
        self.assertTrue(any(m.get("content") == "First selection." for m in branch))
        self.assertFalse(any(m.get("content") in {"Now recommend statistics", "Discarded selection."} for m in branch))
        self.assertFalse(any(call["id"] == "discarded-show" for m in branch for call in m.get("tool_calls", [])))
        self.assertEqual(branch[-1]["content"], "Keep the introductory economics selection instead")
