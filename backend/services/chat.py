"""Conversation orchestration, independent of HTTP response formatting."""
import logging

from backend.llm.gemini_client import stream_reply

logger = logging.getLogger(__name__)


def stream_chat(messages, *, db_path):
    """Yield frontend events; keep provider failure details in server logs."""
    try:
        for text in stream_reply(messages, db_path=db_path):
            if text:
                yield {"type": "text", "text": text}
    except Exception:
        logger.exception("Chat generation failed")
        yield {"type": "error", "message": "Unable to generate a reply. Please try again."}
