"""OpenRouter transport, tool round trips, and failure handling without credentials."""
import json
from datetime import datetime
from unittest.mock import patch

import httpx
import pytest

from server.llm import openrouter_client, provider
from server.routes.chat import Message


def sse(*deltas, done=True):
    lines = [": keepalive", ""]
    lines.extend("data: " + json.dumps({"choices": [{"delta": delta}]}) for delta in deltas)
    if done:
        lines.append("data: [DONE]")
    return "\n\n".join(lines)


def tool(index, name="", arguments="", id=None):
    return {"index": index, "id": id, "function": {"name": name, "arguments": arguments}}


def run_stream(monkeypatch, responses):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setenv("OPENROUTER_MODEL", "test/model")
    requests = []

    def handle(request):
        assert request.url == openrouter_client.CHAT_URL
        assert request.headers["Authorization"] == "Bearer test-key"
        requests.append(json.loads(request.content))
        status, content = responses[len(requests) - 1]
        return httpx.Response(status, text=content)

    client = httpx.Client(transport=httpx.MockTransport(handle))
    with patch.object(openrouter_client.httpx, "Client", return_value=client):
        output = list(openrouter_client.stream_reply(
            [Message(role="user", content="CS 440 in Fall 2026")], db_path="unused.db"))
    return output, requests


def test_fragmented_parallel_tools_preserve_signatures(monkeypatch):
    signature = {"type": "reasoning.encrypted", "data": "signature", "index": 0}
    first = sse(
        {"reasoning_details": [signature], "tool_calls": [
            tool(0, "lookup_", '{"query":', "term-call"),
            tool(1, "lookup_course", '{"code":"CS 440",', "course-call")]},
        {"tool_calls": [tool(0, "term", '"Fall 2026"}'), tool(1, arguments='"term":"2268"}')]},
    )
    with patch.object(openrouter_client, "execute_tool", return_value={"status": "ok"}) as execute:
        output, requests = run_stream(monkeypatch, [(200, first), (200, sse(
            {"content": "Hello"}, {"content": " there"}, {}))])
    assert output == [
        {"type": "tool", "name": "lookup_term", "arguments": {"query": "Fall 2026"}},
        {"type": "tool", "name": "lookup_course", "arguments": {"code": "CS 440", "term": "2268"}},
        "Hello", " there",
    ]
    assert execute.call_count == 2
    assert requests[1]["messages"][2]["reasoning_details"] == [signature]
    assert [m["tool_call_id"] for m in requests[1]["messages"][3:]] == ["term-call", "course-call"]
    for request in requests:
        assert request["model"] == "test/model"
        assert len(request["tools"]) == 10
        assert request["messages"][0]["role"] == "system"


@pytest.mark.parametrize("status,body,message", [
    (401, '{"error":{"message":"bad key"}}', "401"),
    (200, 'data: {"error":{"message":"provider disconnected"}}', "generation failed"),
    (200, sse({}), "no reply"),
    (200, sse({"content": "Partial"}, done=False), "before completion"),
    (200, sse({"tool_calls": [tool(0, "lookup_term", "[]", "call")]}), "invalid tool arguments"),
    (200, sse({"tool_calls": [tool(0, "lookup_term", "{}")]}), "incomplete tool call"),
])
def test_failures(monkeypatch, status, body, message):
    with patch.object(openrouter_client, "execute_tool") as execute:
        with pytest.raises((RuntimeError, httpx.HTTPStatusError), match=message):
            run_stream(monkeypatch, [(status, body)])
        execute.assert_not_called()


def test_spent_budget_refuses_lookups_and_still_answers(monkeypatch):
    monkeypatch.setattr(openrouter_client, "MAX_TOOL_CALLS", 1)
    calls = sse({"tool_calls": [tool(0, "lookup_term", "{}", "one"),
                                tool(1, "lookup_term", "{}", "two")]})
    answer = sse({"content": "Here is what I found."})
    with patch.object(openrouter_client, "execute_tool", return_value={"status": "ok"}) as execute:
        output, requests = run_stream(monkeypatch, [(200, calls), (200, answer)])
    assert execute.call_count == 1
    assert [item["name"] for item in output if isinstance(item, dict)] == ["lookup_term"]
    assert output[-1] == "Here is what I found."
    results = {m["tool_call_id"]: json.loads(m["content"]) for m in requests[1]["messages"] if m["role"] == "tool"}
    retrieved_at = datetime.fromisoformat(results["one"].pop("retrieved_at"))
    assert retrieved_at.utcoffset().total_seconds() == 0
    assert results["one"] == {"status": "ok"}
    assert "retrieved_at" not in results["two"]
    assert results["two"]["status"] == "tool_budget_spent"


def test_model_that_keeps_asking_ends_the_reply(monkeypatch):
    monkeypatch.setattr(openrouter_client, "MAX_TOOL_CALLS", 0)
    call = sse({"tool_calls": [tool(0, "lookup_term", "{}", "again")]})
    with patch.object(openrouter_client, "execute_tool") as execute:
        with pytest.raises(RuntimeError, match="limit exceeded"):
            run_stream(monkeypatch, [(200, call)] * 4)
        execute.assert_not_called()


@pytest.mark.parametrize("setting,module", [(None, "gemini_client"), ("openrouter", "openrouter_client")])
def test_provider_selection(monkeypatch, setting, module):
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    if setting:
        monkeypatch.setenv("LLM_PROVIDER", setting)
    with patch(f"server.llm.{module}.stream_reply", return_value=iter(["Hello"])) as generate:
        assert list(provider.stream_reply([], db_path="test.db")) == ["Hello"]
        generate.assert_called_once_with([], db_path="test.db", profile=None, user_db_path=None, session_token=None, requirements_db_path=None, already_shown=None)


def test_unknown_provider(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "typo")
    with pytest.raises(ValueError, match="LLM_PROVIDER"):
        list(provider.stream_reply([], db_path="test.db"))
