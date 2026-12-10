"""OpenRouter transport, tool round trips, and failure handling without credentials."""
import json
from datetime import datetime
from unittest.mock import patch

import httpx
import pytest

from server.llm import openrouter_client, provider
from server.routes.chat import Message


@pytest.fixture(autouse=True)
def explicit_fallback_configuration(monkeypatch):
    # Most transport tests exercise a single model; default routing is tested below.
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "")


def sse(*deltas, done=True):
    lines = [": keepalive", ""]
    lines.extend("data: " + json.dumps({"choices": [{"delta": delta}]}) for delta in deltas)
    if done:
        lines.append("data: [DONE]")
    return "\n\n".join(lines)


def tool(index, name="", arguments="", id=None):
    return {"index": index, "id": id, "function": {"name": name, "arguments": arguments}}


def run_stream(monkeypatch, responses, **options):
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
            [Message(role="user", content="CS 440 in Fall 2026")], db_path="unused.db", **options))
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
        assert len(request["tools"]) == 11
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


@pytest.mark.parametrize("status,body", [
    (400, '{"error":{"message":"test/model is not a valid model ID"}}'),
    (404, '{"error":{"message":"model retired"}}'),
    (410, "gone"), (429, "rate limited"), (503, "unavailable"),
    (200, 'data: {"error":{"code":503,"message":"unavailable"}}'),
])
def test_unavailable_model_uses_approved_backup(monkeypatch, status, body, caplog):
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", " backup/model, test/model, backup/model, ")
    turns = []
    output, requests = run_stream(monkeypatch, [(status, body), (200, sse({"content": "Recovered"}))],
                                  on_complete=turns.append)
    assert output == ["Recovered"]
    assert [r["model"] for r in requests] == ["test/model", "backup/model"]
    assert turns[0][-1][openrouter_client.MODEL_METADATA] == "backup/model"
    assert "falling back" in caplog.text
    assert "_openrouter_model" not in json.dumps(requests)


@pytest.mark.parametrize("status", [400, 401, 402, 403])
def test_configuration_auth_and_billing_errors_do_not_fallback(monkeypatch, status):
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    with pytest.raises(httpx.HTTPStatusError):
        run_stream(monkeypatch, [(status, '{"error":{"message":"bad request"}}')])


def test_all_models_unavailable_fail_after_one_attempt_each(monkeypatch):
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    with pytest.raises(httpx.HTTPStatusError, match="503"):
        run_stream(monkeypatch, [(404, "retired"), (503, "unavailable")])


def test_partial_stream_never_falls_back(monkeypatch):
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    body = sse({"content": "Partial"}, done=False) + '\n\ndata: {"error":{"code":503}}'
    with pytest.raises(RuntimeError, match="generation failed"):
        run_stream(monkeypatch, [(200, body)])


def test_model_switch_preserves_tool_evidence_without_reexecuting(monkeypatch):
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    signature = {"type": "reasoning.encrypted", "data": "primary-only", "index": 0}
    first = sse({"reasoning_details": [signature], "tool_calls": [
        tool(0, "lookup_term", '{"query":"Fall 2026"}', "term")]})
    turns = []
    with patch.object(openrouter_client, "execute_tool", return_value={"term": "2268"}) as execute:
        output, requests = run_stream(monkeypatch, [
            (200, first), (404, "retired"), (200, sse({"content": "Found it"})),
        ], on_complete=turns.append)
    execute.assert_called_once()
    assert output[-1] == "Found it"
    assert requests[1]["messages"][2]["reasoning_details"] == [signature]
    migrated = requests[2]["messages"]
    assert "primary-only" not in json.dumps(migrated)
    assert "tool_calls" not in migrated[2]
    assert migrated[3]["role"] == "user"
    assert '"term": "2268"' in migrated[3]["content"]
    assert "retrieved_at" in migrated[3]["content"]
    # Follow-up starts on the successful backup and never sends internal metadata.
    _, followup = run_stream(monkeypatch, [(200, sse({"content": "Follow-up"}))], history=turns[0])
    assert followup[0]["model"] == "backup/model"
    assert "_openrouter_model" not in json.dumps(followup)
    assert "primary-only" not in json.dumps(followup)


def test_fallback_configuration_invalidates_history(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "openrouter")
    monkeypatch.setenv("OPENROUTER_MODEL", "test/model")
    monkeypatch.delenv("OPENROUTER_FALLBACK_MODELS", raising=False)
    original = provider.history_key()
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    assert provider.history_key() != original


def test_empty_primary_is_rejected(monkeypatch):
    monkeypatch.setenv("OPENROUTER_MODEL", " ")
    from server.config import openrouter_models
    with pytest.raises(ValueError, match="must not be empty"):
        openrouter_models()


def test_backup_keeps_native_signatures_and_handles_reused_tool_ids(monkeypatch):
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    primary_signature = {"type": "reasoning.encrypted", "data": "primary-only"}
    backup_signature = {"type": "reasoning.encrypted", "data": "backup-only"}
    first = sse({"reasoning_details": [primary_signature], "tool_calls": [
        tool(0, "lookup_term", '{"query":"Fall 2026"}', "reused")]})
    second = sse({"reasoning_details": [backup_signature], "tool_calls": [
        tool(0, "lookup_term", '{"query":"Spring 2027"}', "reused")]})
    with patch.object(openrouter_client, "execute_tool", return_value={"term": "2268"}) as execute:
        _, requests = run_stream(monkeypatch, [
            (200, first), (404, "retired"), (200, second), (200, sse({"content": "Done"})),
        ])
    assert execute.call_count == 2
    assert [r["model"] for r in requests] == ["test/model", "test/model", "backup/model", "backup/model"]
    history = requests[-1]["messages"]
    assert "primary-only" not in json.dumps(history)
    assert history[-2]["reasoning_details"] == [backup_signature]
    assert history[-1]["role"] == "tool"
    assert history[-1]["tool_call_id"] == "reused"


@pytest.mark.parametrize("partial", [False, True])
def test_transport_failure_only_falls_back_before_stream_starts(monkeypatch, partial):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setenv("OPENROUTER_MODEL", "test/model")
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    requests = []

    class BrokenStream(httpx.SyncByteStream):
        def __iter__(self):
            if partial:
                yield (sse({"content": "Partial"}, done=False) + "\n\n").encode()
            raise httpx.ReadError("connection lost")

    def handle(request):
        requests.append(json.loads(request.content))
        if len(requests) == 1:
            return httpx.Response(200, stream=BrokenStream())
        return httpx.Response(200, text=sse({"content": "Recovered"}))

    client = httpx.Client(transport=httpx.MockTransport(handle))
    with patch.object(openrouter_client.httpx, "Client", return_value=client):
        reply = openrouter_client.stream_reply([Message(role="user", content="Hello")], db_path="unused")
        if partial:
            assert next(reply) == "Partial"
            with pytest.raises(httpx.ReadError):
                list(reply)
            assert len(requests) == 1
        else:
            assert list(reply) == ["Recovered"]
            assert [r["model"] for r in requests] == ["test/model", "backup/model"]


def test_retired_model_recovers_with_default_auto_router(monkeypatch):
    monkeypatch.delenv("OPENROUTER_FALLBACK_MODELS", raising=False)
    turns = []
    answer = 'data: ' + json.dumps({"model": "available/model", "choices": [
        {"delta": {"content": "Recovered automatically"}}]}) + '\n\ndata: [DONE]'
    output, requests = run_stream(monkeypatch, [(404, "retired"), (200, answer)], on_complete=turns.append)
    assert output == ["Recovered automatically"]
    assert [r["model"] for r in requests] == ["test/model", "openrouter/auto"]
    assert all(r["provider"]["require_parameters"] is True for r in requests)
    assert all(r["tools"] for r in requests)
    assert turns[0][-1][openrouter_client.ACTUAL_MODEL_METADATA] == "available/model"
    assert turns[0][-1][openrouter_client.MODEL_METADATA] == "openrouter/auto"


def test_auto_router_does_not_replay_signatures_between_selected_models(monkeypatch):
    monkeypatch.delenv("OPENROUTER_FALLBACK_MODELS", raising=False)
    first = sse({"reasoning_details": [{"type": "reasoning.encrypted", "data": "auto-signature"}],
                 "tool_calls": [tool(0, "lookup_term", '{"query":"Fall 2026"}', "term")]})
    turns = []
    with patch.object(openrouter_client, "execute_tool", return_value={"term": "2268"}) as execute:
        _, requests = run_stream(monkeypatch, [
            (404, "retired"), (200, first), (200, sse({"content": "Done"})),
        ], on_complete=turns.append)
    execute.assert_called_once()
    assert requests[-1]["model"] == "openrouter/auto"
    assert "auto-signature" not in json.dumps(requests[-1])
    assert requests[-1]["messages"][-1]["role"] == "user"
    assert '"term": "2268"' in requests[-1]["messages"][-1]["content"]
    _, followup = run_stream(monkeypatch, [(200, sse({"content": "Follow-up"}))], history=turns[0])
    assert followup[0]["model"] == "openrouter/auto"
    assert "auto-signature" not in json.dumps(followup)
    assert "_openrouter_actual_model" not in json.dumps(followup)


@pytest.mark.parametrize("planner", [None, {}])
def test_fallback_preserves_request_scoped_tools_and_planner_context(monkeypatch, planner):
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODELS", "backup/model")
    name = "get_plan" if planner is not None else "lookup_term"
    call = sse({"tool_calls": [tool(0, name, "{}", "call")]})
    with patch.object(openrouter_client, "execute_tool", return_value={"status": "ok"}) as execute:
        _, requests = run_stream(monkeypatch, [
            (404, "retired"), (200, call), (200, sse({"content": "Done"})),
        ], planner=planner)
    expected = openrouter_client.tool_declarations(planner_enabled=planner is not None)
    assert len(requests) == 3
    for request in requests:
        assert [t["function"]["name"] for t in request["tools"]] == [d["name"] for d in expected]
        assert [t["function"]["parameters"] for t in request["tools"]] == [d["parameters_json_schema"] for d in expected]
    execute.assert_called_once()
    if planner is not None:
        assert execute.call_args.kwargs["planner"] is planner
    else:
        assert "planner" not in execute.call_args.kwargs
