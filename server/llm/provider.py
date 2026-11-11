"""Select the configured chat provider without changing the frontend contract."""
import os


def stream_reply(messages, *, db_path, profile=None, user_db_path=None, session_token=None,
                  requirements_db_path=None, already_shown=None):
    provider = os.environ.get("LLM_PROVIDER", "gemini").strip().lower()
    if provider == "gemini":
        from server.llm.gemini_client import stream_reply as generate
    elif provider == "openrouter":
        from server.llm.openrouter_client import stream_reply as generate
    else:
        raise ValueError("LLM_PROVIDER must be gemini or openrouter")
    yield from generate(messages, db_path=db_path, profile=profile, user_db_path=user_db_path,
                         session_token=session_token, requirements_db_path=requirements_db_path,
                         already_shown=already_shown)
