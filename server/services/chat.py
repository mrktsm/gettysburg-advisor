"""Conversation orchestration, independent of HTTP response formatting."""
import logging

from server.llm.provider import stream_reply
from server.services.planner import PlannerSession

logger = logging.getLogger(__name__)


def _with_course_context(message):
    """Prefix a message with the course the student attached to it, as the model reads it."""
    about = getattr(message, "about", None)
    if about is None:
        return message
    note = f"(Asking about {about.code}, {about.title}, {about.term}, from the course list.)"
    return message.model_copy(update={"content": f"{note}\n{message.content}"})


# Raised when the model keeps searching/checking without ever producing a
# card or a word (budget.py's refused-rounds guard, or either client's own
# "nothing came back at all" check) — a dead end in the model's own search,
# not a real backend/provider failure. Shown to the student as an ordinary
# reply instead of the generic error banner, since nothing else is wrong.
_SEARCH_EXHAUSTED_MESSAGES = {
    "Course tool call limit exceeded",
    "Gemini returned no reply",
    "OpenRouter returned no reply",
}
_SEARCH_EXHAUSTED_REPLY = (
    "I wasn't able to find any more matching courses just now. Try asking again, "
    "or let me know a different subject, level, or term to look at."
)


def stream_chat(messages, *, db_path, profile=None, user_db_path=None, session_token=None,
                 requirements_db_path=None, already_shown=None, history=None, on_complete=None, planner=None):
    """Yield frontend events; keep provider failure details in server logs."""
    delivered = False
    try:
        prepared = [_with_course_context(m) for m in messages]
        options = {}
        if history is not None or on_complete is not None:
            options = {"history": history, "on_complete": on_complete}
        if planner is not None:
            options["planner"] = PlannerSession(planner)
        for item in stream_reply(prepared, db_path=db_path, profile=profile,
                                  user_db_path=user_db_path, session_token=session_token,
                                  requirements_db_path=requirements_db_path, already_shown=already_shown,
                                  **options):
            if isinstance(item, str):
                if item:
                    delivered = True
                    yield {"type": "text", "text": item}
            else:
                if item.get("type") in ("courses", "course_card", "plan", "plan_removed", "planner"):
                    delivered = True
                yield item
    except Exception as exc:
        logger.exception("Chat generation failed")
        if not delivered and str(exc) in _SEARCH_EXHAUSTED_MESSAGES:
            yield {"type": "text", "text": _SEARCH_EXHAUSTED_REPLY}
        else:
            yield {"type": "error", "message": "Unable to generate a reply. Please try again."}
