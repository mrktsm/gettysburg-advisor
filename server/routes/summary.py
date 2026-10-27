import logging
import sqlite3

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, model_validator

from server.routes.chat import Message
from server.services.summary import TooLittleContent, build_summary

logger = logging.getLogger(__name__)
router = APIRouter(tags=["summary"])


class SummaryRequest(BaseModel):
    # Unlike /chat, the conversation may end on the assistant's reply.
    messages: list[Message] = Field(min_length=1, max_length=50)

    @model_validator(mode="after")
    def validate_conversation(self):
        if sum(len(message.content) for message in self.messages) > 64000:
            raise ValueError("Conversation must not exceed 64000 characters")
        return self


@router.post("/summary")
def summary(request: SummaryRequest, http_request: Request):
    """Summarize the conversation the client holds; nothing is stored on the server."""
    try:
        return build_summary(request.messages, db_path=http_request.app.state.database_path)
    except TooLittleContent as error:
        raise HTTPException(status_code=422, detail=str(error))
    except sqlite3.Error:
        logger.exception("Summary database lookup failed")
        raise HTTPException(status_code=503, detail="Course data is temporarily unavailable.")
    except Exception:
        logger.exception("Summary generation failed")
        raise HTTPException(status_code=502, detail="Unable to generate a summary. Please try again.")
