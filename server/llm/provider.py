"""Select the configured chat provider without changing the frontend contract."""
import os
import hashlib
from server.llm.prompt import SYSTEM_INSTRUCTION


def history_key():
    """Changing models or instructions invalidates incompatible native history."""
    provider = os.environ.get("LLM_PROVIDER", "gemini").strip().lower()
    model = os.environ.get("MODEL", "") if provider == "gemini" else os.environ.get(
        "OPENROUTER_MODEL", "google/gemini-3.5-flash-lite")
    return hashlib.sha256(f"{provider}:{model}:{SYSTEM_INSTRUCTION}".encode()).hexdigest()


def stream_reply(messages, *, db_path, profile=None, user_db_path=None, session_token=None,
                  requirements_db_path=None, already_shown=None, history=None, on_complete=None, planner=None):
    provider = os.environ.get("LLM_PROVIDER", "gemini").strip().lower()
    if provider == "gemini":
        from server.llm.gemini_client import stream_reply as generate
    elif provider == "openrouter":
        from server.llm.openrouter_client import stream_reply as generate
    else:
        raise ValueError("LLM_PROVIDER must be gemini or openrouter")
    options = {}
    if history is not None or on_complete is not None:
        options = {"history": history, "on_complete": on_complete}
    if planner is not None:
        options["planner"] = planner
    yield from generate(messages, db_path=db_path, profile=profile, user_db_path=user_db_path,
                         session_token=session_token, requirements_db_path=requirements_db_path,
                         already_shown=already_shown, **options)
