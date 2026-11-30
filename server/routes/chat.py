import json
from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator
from server.services.chat import stream_chat
from server.services.planner import PlannerState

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
    planner: PlannerState | None = None

    @model_validator(mode="after")
    def validate_conversation(self):
        if self.messages[-1].role != "user":
            raise ValueError("The last message must be from the user")
        if sum(len(message.content) for message in self.messages) > 64000:
            raise ValueError("Conversation must not exceed 64000 characters")
        return self

@router.post("/chat")
def chat(request: ChatRequest, http_request: Request):
    def generate():
        for event in stream_chat(request.messages, db_path=http_request.app.state.database_path, planner=request.planner):
            yield json.dumps(event) + "\n"

    return StreamingResponse(generate(), media_type="application/x-ndjson")
