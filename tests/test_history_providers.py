"""Real provider serialization with simulated model transport across turns."""
import json
from types import SimpleNamespace
from unittest.mock import Mock, patch

import httpx
from google.genai import types

from server.llm import gemini_client, openrouter_client
from server.routes.chat import Message
from tests.test_openrouter import sse, tool


def test_openrouter_reuses_tool_evidence_and_signatures(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    signature = {"type": "reasoning.encrypted", "data": "signature", "index": 0}
    replies = [
        sse({"reasoning_details": [signature], "tool_calls": [
            tool(0, "search_knowledge", '{"query":"Math requirements"}', "search")]}),
        sse({"content": "Core and electives."}),
        sse({"content": "Those are electives."}),
    ]
    requests, turns = [], []

    def handle(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, text=replies[len(requests) - 1])

    client = httpx.Client(transport=httpx.MockTransport(handle))
    with patch.object(openrouter_client.httpx, "Client", return_value=client), patch.object(
        openrouter_client, "execute_tool", return_value={"text": "Math evidence", "url": "https://example.edu/math"}
    ) as execute:
        list(openrouter_client.stream_reply([Message(role="user", content="Math requirements")],
             db_path="unused", on_complete=turns.append))
    client = httpx.Client(transport=httpx.MockTransport(handle))
    with patch.object(openrouter_client.httpx, "Client", return_value=client), patch.object(
        openrouter_client, "execute_tool"
    ) as execute_followup:
        list(openrouter_client.stream_reply([Message(role="user", content="Which are electives?")],
             db_path="unused", history=turns[0], on_complete=turns.append))
    execute.assert_called_once()
    execute_followup.assert_not_called()
    restored = requests[2]["messages"]
    assert restored[2]["reasoning_details"] == [signature]
    result = json.loads(restored[3]["content"])
    assert result["text"] == "Math evidence"
    assert result["url"] == "https://example.edu/math"
    assert result["retrieved_at"]
    assert restored[-1]["content"] == "Which are electives?"
    assert len(turns[1]) == 2  # callback returns only the new turn


def test_gemini_history_survives_json_roundtrip(monkeypatch):
    monkeypatch.setenv("API_KEY", "test")
    monkeypatch.setenv("MODEL", "test")
    signature = b"\xff\x00\x80opaque-signature"
    responses = iter([
        [types.Part(function_call=types.FunctionCall(name="search_knowledge", id="search",
                    args={"query": "Math requirements"}), thought_signature=signature)],
        [types.Part(text="Core and electives.")],
        [types.Part(text="Those are electives.")],
    ])
    requests, turns = [], []

    def generate(**kwargs):
        requests.append(list(kwargs["contents"]))
        return iter([SimpleNamespace(candidates=[SimpleNamespace(
            content=types.Content(role="model", parts=next(responses)))])])

    client = Mock()
    client.__enter__ = Mock(return_value=client)
    client.__exit__ = Mock(return_value=False)
    client.models.generate_content_stream.side_effect = generate
    with patch.object(gemini_client, "Client", return_value=client), patch.object(
        gemini_client, "execute_tool", return_value={"text": "Math evidence"}
    ) as execute:
        list(gemini_client.stream_reply([Message(role="user", content="Math requirements")],
             db_path="unused", on_complete=turns.append))
        # The memory store uses JSON; verify signatures survive that serialization boundary.
        restored = json.loads(json.dumps(turns[0]))
        list(gemini_client.stream_reply([Message(role="user", content="Which are electives?")],
             db_path="unused", history=restored, on_complete=turns.append))
    execute.assert_called_once()
    assert requests[2][1].parts[0].thought_signature == signature
    assert requests[2][2].parts[0].function_response.response["text"] == "Math evidence"
    assert requests[2][-1].parts[0].text == "Which are electives?"
    assert len(turns[1]) == 2
