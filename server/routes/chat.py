import json
from fastapi import APIRouter, Header, Request
from fastapi.responses import StreamingResponse
from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator
from server.services import intake as intake_service
from server.services.chat import stream_chat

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

    @model_validator(mode="after")
    def validate_conversation(self):
        if self.messages[-1].role != "user":
            raise ValueError("The last message must be from the user")
        if sum(len(message.content) for message in self.messages) > 64000:
            raise ValueError("Conversation must not exceed 64000 characters")
        return self

@router.post("/chat")
def chat(request: ChatRequest, http_request: Request, x_session_id: str | None = Header(default=None)):
    profile = _profile_for(x_session_id, http_request.app.state.user_database_path)

    def generate():
        for event in stream_chat(
            request.messages, db_path=http_request.app.state.database_path, profile=profile,
            user_db_path=http_request.app.state.user_database_path, session_token=x_session_id,
            requirements_db_path=http_request.app.state.requirements_database_path,
        ):
            yield json.dumps(event) + "\n"

    return StreamingResponse(generate(), media_type="application/x-ndjson")
