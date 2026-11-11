"""Checkpoint retention and HTTP continuation without external model calls."""
import json
from unittest.mock import patch

from fastapi.testclient import TestClient

from server.app import create_app
from server.services import conversations
from server.services.conversations import ConversationStore


def test_store_isolation_expiry_and_restart(monkeypatch):
    store = ConversationStore()
    token = store.save("one", "gemini", [[{"role": "user", "parts": [{"text": "hello"}]}]])
    assert store.load(token, "one", "gemini")
    assert ConversationStore().load(token, "one", "gemini") is None
    assert store.load(token, "two", "gemini") is None
    assert store.load(token, "one", "openrouter") is None
    monkeypatch.setattr(conversations.time, "monotonic", lambda: 10**12)
    assert store.load(token, "one", "gemini") is None


def test_limits_evict_whole_turns_and_old_checkpoints(monkeypatch):
    monkeypatch.setattr(conversations, "MAX_TURNS", 2)
    monkeypatch.setattr(conversations, "MAX_CHECKPOINTS", 2)
    store = ConversationStore()
    turns = [[{"call": n}, {"result": n}] for n in range(4)]
    first = store.save("one", "key", turns)
    assert store.load(first, "one", "key") == turns[-2:]
    store.save("one", "key", turns)
    newest = store.save("one", "key", turns)
    assert store.load(first, "one", "key") is None
    monkeypatch.setattr(conversations, "MAX_HISTORY_BYTES", 30)
    small = store.save("one", "key", turns)
    assert store.load(small, "one", "key") == turns[-1:]
    # Immutable checkpoints used by concurrent branches are never overwritten.
    assert store.load(newest, "one", "key") == turns[-2:]


def test_followup_and_retry_restore_only_the_selected_checkpoint():
    app = create_app()
    received = []

    def generate(messages, *, db_path, history, on_complete, **_unused):
        received.append(history)
        yield "Answer"
        on_complete([{"role": "user", "content": messages[-1].content},
                     {"role": "tool", "content": "Math electives evidence"},
                     {"role": "assistant", "content": "Answer"}])

    with patch("server.services.chat.stream_reply", side_effect=generate):
        with TestClient(app) as client:
            first = client.post("/chat", json={"conversation_id": "one", "messages": [
                {"role": "user", "content": "Math requirements"}]}).text
            token = json.loads(first.splitlines()[-1])["context_id"]
            followup = {"conversation_id": "one", "context_id": token, "messages": [
                {"role": "user", "content": "Which are electives?"}]}
            assert client.post("/chat", json=followup).status_code == 200
            assert client.post("/chat", json=followup).status_code == 200
            assert received[0] == []
            assert received[1] == received[2]
            assert received[1][1]["content"] == "Math electives evidence"
            assert client.post("/chat", json={**followup, "conversation_id": "other"}).status_code == 409
            assert len(received) == 3


def test_failure_never_emits_checkpoint():
    def fail(*args, **kwargs):
        yield "Partial"
        raise RuntimeError("disconnected")

    with patch("server.services.chat.stream_reply", side_effect=fail):
        with TestClient(create_app()) as client:
            response = client.post("/chat", json={"conversation_id": "one", "messages": [
                {"role": "user", "content": "Math requirements"}]})
    assert '"type": "error"' in response.text
    assert '"context_id"' not in response.text


def test_oversized_single_turn_does_not_create_empty_checkpoint(monkeypatch):
    monkeypatch.setattr(conversations, "MAX_HISTORY_BYTES", 10)
    store = ConversationStore()
    assert store.save("one", "key", [[{"text": "x" * 100}]]) is None


def test_checkpoint_is_independent_of_mutable_inputs_and_loaded_results():
    store = ConversationStore()
    turns = [[{"content": "Original evidence"}]]
    token = store.save("one", "key", turns)
    turns[0][0]["content"] = "Changed input"
    loaded = store.load(token, "one", "key")
    assert loaded[0][0]["content"] == "Original evidence"
    loaded[0][0]["content"] = "Changed output"
    assert store.load(token, "one", "key")[0][0]["content"] == "Original evidence"


def test_memory_store_does_not_create_database_files(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    # Obsolete configuration must not re-enable disk persistence.
    monkeypatch.setenv("CONVERSATION_DB_PATH", str(tmp_path / "history.db"))
    store = ConversationStore()
    token = store.save("one", "key", [[{"content": "Student question"}]])
    assert store.load(token, "one", "key")
    assert list(tmp_path.iterdir()) == []
