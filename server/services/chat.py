"""Conversation orchestration, independent of HTTP response formatting."""
import logging

from server.llm.provider import stream_reply

logger = logging.getLogger(__name__)


def _with_course_context(message):
    """Prefix a message with the course the student attached to it, as the model reads it."""
    about = getattr(message, "about", None)
    if about is None:
        return message
    note = f"(Asking about {about.code}, {about.title}, {about.term}, from the course list.)"
    return message.model_copy(update={"content": f"{note}\n{message.content}"})


def stream_chat(messages, *, db_path, history=None, on_complete=None):
    """Yield frontend events; keep provider failure details in server logs."""
    try:
        prepared = [_with_course_context(m) for m in messages]
        options = {}
        if history is not None or on_complete is not None:
            options = {"history": history, "on_complete": on_complete}
        for item in stream_reply(prepared, db_path=db_path, **options):
            if isinstance(item, str):
                if item:
                    yield {"type": "text", "text": item}
            else:
                yield item
    except Exception:
        logger.exception("Chat generation failed")
        yield {"type": "error", "message": "Unable to generate a reply. Please try again."}
