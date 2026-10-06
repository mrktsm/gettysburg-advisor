"""Streaming text generation via the Gemini API."""
import os
from google.genai import Client

_ROLE_MAP = {"user": "user", "assistant": "model"}

def _to_contents(messages):
    return [
        {"role": _ROLE_MAP.get(message.role, message.role),
         "parts": [{"text": message.content}]}
        for message in messages
    ]

def stream_reply(messages):
    """Yield text chunks from Gemini for the given conversation."""
    client = Client(api_key=os.environ["API_KEY"])
    for chunk in client.models.generate_content_stream(
        model=os.environ["MODEL"],
        contents=_to_contents(messages),
    ):
        if chunk.text:
            yield chunk.text
