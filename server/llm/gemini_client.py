"""Streaming text generation via the Gemini API."""
import os
from datetime import datetime, timezone
from google.genai import Client, types
from server.llm.tools import TOOL_DECLARATIONS, execute_tool, split_display

from server.llm.prompt import MAX_TOOL_CALLS, SYSTEM_INSTRUCTION

_ROLE_MAP = {"user": "user", "assistant": "model"}

def _to_contents(messages) -> list[types.Content]:
    return [
        types.Content(
            role=_ROLE_MAP[message.role],
            parts=[types.Part(text=message.content)],
        )
        for message in messages
    ]

def stream_reply(messages, *, db_path, history=None, on_complete=None):
    """Stream reply text as plain strings, and each tool call as an event dict.

    A tool event is yielded before the call runs, so the UI can say what it is
    waiting on during the gap between the question and the first words. A
    show_courses call also yields a courses event with the cards to display.
    """
    contents = [types.Content.model_validate(item) for item in (history or [])]
    start = len(contents)
    contents.extend(_to_contents(messages))
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_INSTRUCTION,
        tools=[types.Tool(function_declarations=[
            types.FunctionDeclaration(**declaration) for declaration in TOOL_DECLARATIONS
        ])],
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
    )
    calls_used = 0
    with Client(api_key=os.environ["API_KEY"], http_options=types.HttpOptions(timeout=60000)) as client:
        while True:
            parts = []
            for chunk in client.models.generate_content_stream(
                model=os.environ["MODEL"], contents=contents, config=config,  # type: ignore[arg-type]
            ):
                if not chunk.candidates or not chunk.candidates[0].content:
                    continue
                for part in chunk.candidates[0].content.parts or []:
                    parts.append(part)
                    if part.text and not part.thought:
                        yield part.text
            calls = [part.function_call for part in parts if part.function_call]
            if not calls:
                if not any(part.text and not part.thought for part in parts):
                    raise RuntimeError("Gemini returned no reply")
                contents.append(types.Content(role="model", parts=parts))
                if on_complete:
                    on_complete([item.model_dump(mode="json", exclude_none=True)
                                 for item in contents[start:]])
                return
            if calls_used + len(calls) > MAX_TOOL_CALLS:
                raise RuntimeError("Course tool call limit exceeded")
            calls_used += len(calls)

            # Keep original parts, including thought signatures, for Gemini.
            contents.append(types.Content(role="model", parts=parts))
            responses = []
            for call in calls:
                yield {"type": "tool", "name": call.name, "arguments": dict(call.args or {})}
                result, display = split_display(call.name, execute_tool(call.name, call.args, db_path=db_path))
                if display:
                    yield display
                result = {**result, "retrieved_at": datetime.now(timezone.utc).isoformat()}
                responses.append(types.Part(function_response=types.FunctionResponse(
                    name=call.name, id=call.id, response=result,
                )))
            contents.append(types.Content(role="user", parts=responses))
