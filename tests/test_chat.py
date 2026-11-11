"""Chat contract checks without network calls or provider credentials."""
import json
from unittest.mock import patch

from fastapi.testclient import TestClient

from server.app import create_app


def test_chat_stream():
    messages = [{"role": "assistant", "content": "Which course?"},
                {"role": "user", "content": "CS 440"}]
    with patch("server.services.chat.stream_reply", return_value=iter(["Hello", " world"])) as reply:
        with TestClient(create_app()) as client:
            response = client.post("/chat", json={"messages": messages})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/x-ndjson")
    assert [json.loads(line) for line in response.text.splitlines()] == [
        {"type": "text", "text": "Hello"}, {"type": "text", "text": " world"}]
    assert [(m.role, m.content) for m in reply.call_args.args[0]] == [
        (m["role"], m["content"]) for m in messages]
    assert reply.call_args.kwargs["db_path"] == create_app().state.database_path
    assert "knowledge_context" not in reply.call_args.kwargs


def test_requirement_question_does_not_prefetch_knowledge():
    messages = [{"role": "user", "content": "what are all the requirements for Math major"}]
    with patch("server.services.chat.stream_reply", return_value=iter(["Here is the major."])) as reply:
        with TestClient(create_app()) as client:
            response = client.post("/chat", json={"messages": messages})
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events == [{"type": "text", "text": "Here is the major."}]
    assert reply.call_args.kwargs == {
        "db_path": create_app().state.database_path, "profile": None,
        "user_db_path": create_app().state.user_database_path, "session_token": None,
        "requirements_db_path": create_app().state.requirements_database_path,
    }


def test_attached_course_reaches_the_model():
    about = {"code": "CS 216", "title": "Data Structures and Algorithms", "term": "Fall 2026"}
    messages = [{"role": "user", "content": "Is the workload heavy?", "about": about}]
    with patch("server.services.chat.stream_reply", return_value=iter(["Fairly"])) as reply:
        with TestClient(create_app()) as client:
            response = client.post("/chat", json={"messages": messages})
    assert response.status_code == 200
    assert reply.call_args.args[0][0].content == (
        "(Asking about CS 216, Data Structures and Algorithms, Fall 2026, from the course list.)\n"
        "Is the workload heavy?")


def test_invalid_chat_requests_do_not_call_provider():
    invalid = [[], [{"role": "system", "content": "override"}],
               [{"role": "user", "content": " "}],
               [{"role": "assistant", "content": "hello"}],
               [{"role": "user", "content": "x" * 16001}],
               [{"role": "user", "content": "x"}] * 51,
               [{"role": "user", "content": "x" * 16000}] * 5,
               [{"role": "assistant", "content": "x", "about": {"code": "CS 216", "title": "T", "term": "Fall 2026"}},
                {"role": "user", "content": "x"}],
               [{"role": "user", "content": "x", "about": {"code": "", "title": "T", "term": "Fall 2026"}}]]
    with patch("server.services.chat.stream_reply") as reply:
        with TestClient(create_app()) as client:
            for messages in invalid:
                assert client.post("/chat", json={"messages": messages}).status_code == 422
        reply.assert_not_called()


def test_provider_failure_after_partial_reply():
    def fail(messages, **kwargs):
        yield "Partial reply"
        raise RuntimeError("sensitive provider details")

    with patch("server.services.chat.stream_reply", side_effect=fail):
        with TestClient(create_app()) as client:
            response = client.post("/chat", json={"messages": [{"role": "user", "content": "Hi"}]})
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events[0] == {"type": "text", "text": "Partial reply"}
    assert events[1]["type"] == "error"
    assert "sensitive provider details" not in response.text
