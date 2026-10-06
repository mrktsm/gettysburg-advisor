import json
from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator
from backend.services.chat import stream_chat

router = APIRouter(tags=["chat"])

class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=16000)

    @field_validator("content")
    @classmethod
    def reject_blank_content(cls, value):
        if not value.strip():
            raise ValueError("Message content must not be blank")
        return value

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
def chat(request: ChatRequest):
    def generate():
        for event in stream_chat(request.messages):
            yield json.dumps(event) + "\n"

    return StreamingResponse(generate(), media_type="application/x-ndjson")
