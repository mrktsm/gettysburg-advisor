"""Select the configured chat provider without changing the frontend contract."""
import os


def stream_reply(messages, *, db_path, planner=None):
    provider = os.environ.get("LLM_PROVIDER", "gemini").strip().lower()
    if provider == "gemini":
        from server.llm.gemini_client import stream_reply as generate
    elif provider == "openrouter":
        from server.llm.openrouter_client import stream_reply as generate
    else:
        raise ValueError("LLM_PROVIDER must be gemini or openrouter")
    context = {"planner": planner} if planner is not None else {}
    yield from generate(messages, db_path=db_path, **context)
