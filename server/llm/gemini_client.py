"""Streaming text generation via the Gemini API."""
import os
from datetime import datetime, timezone
from google.genai import Client, types
from server.llm.tools import execute_tool, split_display, tool_declarations

from server.llm.budget import BUDGET_SPENT, ToolBudget
from server.llm.prompt import MAX_TOOL_CALLS, system_instruction

_ROLE_MAP = {"user": "user", "assistant": "model"}

def _to_contents(messages) -> list[types.Content]:
    return [
        types.Content(
            role=_ROLE_MAP[message.role],
            parts=[types.Part(text=message.content)],
        )
        for message in messages
    ]

def stream_reply(messages, *, db_path, profile=None, user_db_path=None, session_token=None,
                  requirements_db_path=None, already_shown=None, history=None, on_complete=None, planner=None):
    """Stream reply text as plain strings, and each tool call as an event dict.

    A tool event is yielded before the call runs, so the UI can say what it is
    waiting on during the gap between the question and the first words. A
    show_courses call also yields a courses event with the cards to display.
    """
    contents = [types.Content.model_validate(item) for item in (history or [])]
    start = len(contents)
    contents.extend(_to_contents(messages))
    config = types.GenerateContentConfig(
        system_instruction=system_instruction(db_path, profile=profile, requirements_db_path=requirements_db_path, planner_enabled=planner is not None),
        tools=[types.Tool(function_declarations=[
            types.FunctionDeclaration(**declaration) for declaration in tool_declarations(planner_enabled=planner is not None)
        ])],
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
    )
    planner_context = {"planner": planner} if planner is not None else {}
    budget = ToolBudget(MAX_TOOL_CALLS)
    # Seeded with every course the client already showed earlier in the
    # conversation (not just this reply) — split_display's own dedup then
    # strips a repeat from show_courses's cards no matter how far back it was
    # first shown, a hard backstop on top of the "(Courses shown: ...)" note
    # the model is merely told to read.
    shown_ids = set(already_shown or ())
    # Whether the student has been given anything yet: words, or cards. A closing message may be empty.
    delivered = False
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
                        delivered = True
                        yield part.text
            calls = [part.function_call for part in parts if part.function_call]
            if not calls:
                if not delivered and not any(part.text and not part.thought for part in parts):
                    raise RuntimeError("Gemini returned no reply")
                contents.append(types.Content(role="model", parts=parts))
                if on_complete:
                    on_complete([item.model_dump(mode="json", exclude_none=True)
                                 for item in contents[start:]])
                return
            # Keep original parts, including thought signatures, for Gemini.
            contents.append(types.Content(role="model", parts=parts))
            responses = []
            allowed = budget.plan_round([call.name for call in calls])
            for call, may_run in zip(calls, allowed):
                if may_run:
                    yield {"type": "tool", "name": call.name, "arguments": dict(call.args or {})}
                    result, display = split_display(call.name, execute_tool(
                        call.name, call.args, db_path=db_path,
                        user_db_path=user_db_path, session_token=session_token,
                        **planner_context,
                    ), shown_ids)
                    if display:
                        delivered = True
                        yield display
                    result = {**result, "retrieved_at": datetime.now(timezone.utc).isoformat()}
                else:
                    result = BUDGET_SPENT
                responses.append(types.Part(function_response=types.FunctionResponse(
                    name=call.name, id=call.id, response=result,
                )))
            contents.append(types.Content(role="user", parts=responses))
