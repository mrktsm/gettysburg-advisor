import json
import logging
import time
from uuid import UUID
from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import StreamingResponse
from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator
from server.services import intake as intake_service
from server.services import session as session_service
from server.services.chat import stream_chat
from server.llm.provider import history_key
from server.services.planner import PlannerState

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])


def _profile_for(token, user_db_path):
    """The session's saved profile, so the model can see it this turn — or
    None for an unknown/missing token, a session with no profile yet, or no
    token at all (no X-Session-Id, e.g. the course-list preview). Never
    raises: a profile-less chat is still a normal chat, just without the
    note `prompt.py: profile_note` would otherwise add.
    """
    if not token:
        return None
    result = intake_service.get_profile(db_path=user_db_path, token=token)
    return result["profile"] if result["status"] == "ok" else None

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
    # Every course the client has already shown anywhere earlier in this
    # conversation (course card id, or code when there's no id) — a hard,
    # server-enforced "don't show this again" list, checked in the tool
    # dispatch itself (split_display's own dedup, widened to span the whole
    # conversation instead of just one reply) rather than left to the model's
    # own judgment from the "(Courses shown: ...)" note alone.
    already_shown: list[str] = Field(default_factory=list, max_length=500)
    conversation_id: str | None = Field(default=None, min_length=1, max_length=100)
    context_id: UUID | None = None
    planner: PlannerState | None = None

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
def chat(request: ChatRequest, http_request: Request, x_session_id: str | None = Header(default=None)):
    """Unlike every `require_session`-gated route, a session is optional
    here (mock replies and the course-list preview have none at all) — but
    when one IS given, it must be validated and touched exactly like those
    routes do, not merely read. Before this, a long-idle session could keep
    answering chat forever (nothing here ever bumped `last_active_at` or
    rejected a stale one) while any other route — "My Profile", export,
    degree progress — would suddenly 410 on it the first time it was
    touched, deleting it out from under a conversation that looked, to the
    student, like it was still working fine. Validating here too means a
    genuinely stale session is rejected on its very next chat message, the
    same as everywhere else, and an actively-chatting one never goes idle
    in the first place.
    """
    if x_session_id and session_service.touch_and_validate(
        db_path=http_request.app.state.user_database_path, token=x_session_id,
    ) is None:
        raise HTTPException(status_code=410, detail="Session is missing, unknown, or has ended.")

    profile = _profile_for(x_session_id, http_request.app.state.user_database_path)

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
        if request.planner is not None:
            options["planner"] = request.planner
        for event in stream_chat(
            request.messages, db_path=http_request.app.state.database_path, profile=profile,
            user_db_path=http_request.app.state.user_database_path, session_token=x_session_id,
            requirements_db_path=http_request.app.state.requirements_database_path,
            already_shown=request.already_shown, **options,
        ):
            if first_response_ms is None and event["type"] in {"text", "courses", "planner"}:
                first_response_ms = int((time.monotonic() - started) * 1000)
            tools_used += event["type"] == "tool"
            failed |= event["type"] == "error"
            yield json.dumps(event) + "\n"
        if checkpoint_id and not failed:
            yield json.dumps({"type": "context", "context_id": checkpoint_id}) + "\n"
        logger.info("Chat completed: reused_turns=%d tool_calls=%d first_response_ms=%s elapsed_ms=%d failed=%s",
                    len(turns), tools_used, first_response_ms, (time.monotonic() - started) * 1000, failed)

    return StreamingResponse(generate(), media_type="application/x-ndjson")
