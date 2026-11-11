"""Chat contract checks without network calls or provider credentials."""
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from server.app import create_app
from server.stores import session_store

REPO_ROOT = Path(__file__).resolve().parents[1]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _temp_user_db(tmp_path):
    user_db = tmp_path / "user_test.db"
    with sqlite3.connect(user_db) as con:
        con.executescript((REPO_ROOT / "database/user_schema.sql").read_text())
    return user_db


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
        "requirements_db_path": create_app().state.requirements_database_path, "already_shown": [],
    }


def test_already_shown_defaults_to_empty_and_is_forwarded_when_given():
    messages = [{"role": "user", "content": "Suggest more courses"}]
    with patch("server.services.chat.stream_reply", return_value=iter(["More courses coming up."])) as reply:
        with TestClient(create_app()) as client:
            client.post("/chat", json={"messages": messages, "already_shown": ["010-ECON 103", "ECON 241"]})
    assert reply.call_args.kwargs["already_shown"] == ["010-ECON 103", "ECON 241"]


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


def test_search_exhausted_with_nothing_delivered_yet_is_a_plain_reply_not_an_error_banner():
    # budget.py's own refused-rounds guard, and either client's "nothing came
    # back at all" check, raise this when the model keeps searching without
    # ever producing a card or a word -- a dead end in its own search, not a
    # real failure, so the student should see an ordinary reply, never the
    # red error banner (which the "Try again" test below still covers).
    def fail(messages, **kwargs):
        raise RuntimeError("Course tool call limit exceeded")
        yield  # pragma: no cover - makes this a generator

    with patch("server.services.chat.stream_reply", side_effect=fail):
        with TestClient(create_app()) as client:
            response = client.post("/chat", json={"messages": [{"role": "user", "content": "Suggest more courses"}]})
    events = [json.loads(line) for line in response.text.splitlines()]
    assert len(events) == 1
    assert events[0]["type"] == "text"
    assert "Course tool call limit exceeded" not in events[0]["text"]


def test_search_exhausted_after_partial_reply_still_gets_the_error_banner():
    # Once something was already delivered, an unexplained cutoff is still
    # worth flagging as an error (same as any other mid-stream failure) --
    # the graceful fallback only replaces a reply that would otherwise be
    # completely empty.
    def fail(messages, **kwargs):
        yield "Here are some options so far."
        raise RuntimeError("Gemini returned no reply")

    with patch("server.services.chat.stream_reply", side_effect=fail):
        with TestClient(create_app()) as client:
            response = client.post("/chat", json={"messages": [{"role": "user", "content": "Suggest more courses"}]})
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events[0] == {"type": "text", "text": "Here are some options so far."}
    assert events[1]["type"] == "error"


# ---------------------------------------------------------------------------
# /chat's own session validation (matches every require_session-gated route):
# before this, nothing here ever rejected or extended a stale session -- a
# long-idle tab could keep "chatting" against a session that any other route
# (My Profile, export, degree progress) would immediately 410 and delete the
# moment it was touched, with no warning the chat side was ever out of sync.
# ---------------------------------------------------------------------------

def test_no_session_header_still_works(tmp_path):
    app = create_app(user_db_path=_temp_user_db(tmp_path))
    with patch("server.services.chat.stream_reply", return_value=iter(["Hello"])) as reply:
        with TestClient(app) as client:
            response = client.post("/chat", json={"messages": [{"role": "user", "content": "Hi"}]})
    assert response.status_code == 200
    assert reply.call_args.kwargs["session_token"] is None


def test_unknown_session_token_is_410_and_never_reaches_the_provider(tmp_path):
    app = create_app(user_db_path=_temp_user_db(tmp_path))
    with patch("server.services.chat.stream_reply") as reply:
        with TestClient(app) as client:
            response = client.post(
                "/chat", json={"messages": [{"role": "user", "content": "Hi"}]},
                headers={"X-Session-Id": "nope"},
            )
    assert response.status_code == 410
    reply.assert_not_called()


def test_a_session_idle_too_long_is_410_deleted_and_never_reaches_the_provider(tmp_path):
    user_db = _temp_user_db(tmp_path)
    app = create_app(user_db_path=user_db)
    token = session_store.create_session(user_db, "stale-tok", _now())["token"]
    # Backdate last_active_at past the default 120-minute idle cutoff --
    # the same staleness every other require_session route already rejects.
    stale = (datetime.now(timezone.utc) - timedelta(minutes=200)).isoformat()
    session_store.touch_last_active(user_db, token, stale)

    with patch("server.services.chat.stream_reply") as reply:
        with TestClient(app) as client:
            response = client.post(
                "/chat", json={"messages": [{"role": "user", "content": "Hi"}]},
                headers={"X-Session-Id": token},
            )
    assert response.status_code == 410
    reply.assert_not_called()
    assert session_store.get_by_token(user_db, token) is None  # deleted, same as require_session


def test_a_live_session_is_touched_so_an_active_conversation_never_goes_idle(tmp_path):
    user_db = _temp_user_db(tmp_path)
    app = create_app(user_db_path=user_db)
    created_at = (datetime.now(timezone.utc) - timedelta(minutes=30)).isoformat()
    token = session_store.create_session(user_db, "live-tok", created_at)["token"]

    with patch("server.services.chat.stream_reply", return_value=iter(["Hello"])):
        with TestClient(app) as client:
            response = client.post(
                "/chat", json={"messages": [{"role": "user", "content": "Hi"}]},
                headers={"X-Session-Id": token},
            )
    assert response.status_code == 200
    assert session_store.get_by_token(user_db, token)["last_active_at"] > created_at
