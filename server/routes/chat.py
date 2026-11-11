import json
import logging
import time
from uuid import UUID
from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import StreamingResponse
from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator
from server.services.chat import stream_chat
from server.llm.provider import history_key

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])

class CourseContext(BaseModel):
    """The course a student attached to their message from the course list."""
    code: str = Field(min_length=1, max_length=20)
    title: str = Field(min_length=1, max_length=200)
    term: str = Field(min_length=1, max_length=40)

class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=16000)
    about: CourseContext | None = None

    @field_validator("content")
    @classmethod
    def reject_blank_content(cls, value):
        if not value.strip():
            raise ValueError("Message content must not be blank")
        return value

    @model_validator(mode="after")
    def only_students_attach_courses(self):
        if self.about is not None and self.role != "user":
            raise ValueError("Only user messages can be about a course")
        return self

class ChatRequest(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=50)
    conversation_id: str | None = Field(default=None, min_length=1, max_length=100)
    context_id: UUID | None = None

    @model_validator(mode="after")
    def validate_conversation(self):
        if self.context_id and not self.conversation_id:
            raise ValueError("A context ID requires a conversation ID")
        if self.messages[-1].role != "user":
            raise ValueError("The last message must be from the user")
        if sum(len(message.content) for message in self.messages) > 64000:
            raise ValueError("Conversation must not exceed 64000 characters")
        return self

@router.post("/chat")
def chat(request: ChatRequest, http_request: Request):
    store = http_request.app.state.conversations
    key = history_key()
    turns = []
    if request.context_id:
        turns = store.load(str(request.context_id), request.conversation_id, key)
        if turns is None:
            raise HTTPException(status_code=409, detail="Conversation context expired; resend visible history.")

    def generate():
        started = time.monotonic()
        checkpoint_id = None
        tools_used = 0
        failed = False
        first_response_ms = None

        def completed(turn):
            nonlocal checkpoint_id
            checkpoint_id = store.save(request.conversation_id, key, [*turns, turn])

        options = {}
        if request.conversation_id:
            options = {"history": [item for turn in turns for item in turn], "on_complete": completed}
        for event in stream_chat(request.messages, db_path=http_request.app.state.database_path, **options):
            if first_response_ms is None and event["type"] in {"text", "courses"}:
                first_response_ms = int((time.monotonic() - started) * 1000)
            tools_used += event["type"] == "tool"
            failed |= event["type"] == "error"
            yield json.dumps(event) + "\n"
        if checkpoint_id and not failed:
            yield json.dumps({"type": "context", "context_id": checkpoint_id}) + "\n"
        logger.info("Chat completed: reused_turns=%d tool_calls=%d first_response_ms=%s elapsed_ms=%d failed=%s",
                    len(turns), tools_used, first_response_ms, (time.monotonic() - started) * 1000, failed)

    return StreamingResponse(generate(), media_type="application/x-ndjson")
