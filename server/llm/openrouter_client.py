"""OpenRouter streaming chat and application-controlled course tool calls."""
import json
import os
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any, Callable, TypedDict

import httpx

from server.llm.budget import BUDGET_SPENT, ToolBudget
from server.llm.prompt import MAX_TOOL_CALLS, system_instruction
from server.llm.tools import execute_tool, split_display, tool_declarations

CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"

class ToolFunction(TypedDict):
    name: str
    arguments: str


class ToolCall(TypedDict):
    id: str
    type: str
    function: ToolFunction


def stream_reply(
    messages, *, db_path,
    profile=None, user_db_path=None, session_token=None, requirements_db_path=None, already_shown=None,
    history: list[dict[str, Any]] | None = None,
    on_complete: Callable[[list[dict[str, Any]]], None] | None = None,
    planner=None,
):
    """Yield text, tool activity, and course cards, retaining signatures in tool round trips."""
    provider_history: list[dict[str, Any]] = [
        {"role": "system", "content": system_instruction(db_path, profile=profile, requirements_db_path=requirements_db_path, planner_enabled=planner is not None)},
        *deepcopy(history or []),
    ]
    start = len(provider_history)
    provider_history.extend([
        {"role": message.role, "content": message.content} for message in messages
    ])
    planner_context = {"planner": planner} if planner is not None else {}
    tools = [
        {"type": "function", "function": {
            "name": declaration["name"],
            "description": declaration["description"],
            "parameters": declaration["parameters_json_schema"],
        }}
        for declaration in tool_declarations(planner_enabled=planner is not None)
    ]
    budget = ToolBudget(MAX_TOOL_CALLS)
    # Seeded with every course the client already showed earlier in the
    # conversation (not just this reply) — split_display's own dedup then
    # strips a repeat from show_courses's cards no matter how far back it was
    # first shown, a hard backstop on top of the "(Courses shown: ...)" note
    # the model is merely told to read.
    shown_ids = set(already_shown or ())
    # Whether the student has been given anything yet: words, or cards. A closing message may be empty.
    delivered = False
    with httpx.Client(timeout=60) as client:
        while True:
            text_parts: list[str] = []
            reasoning_details: list[dict[str, Any]] = []
            calls: dict[int, ToolCall] = {}
            completed = False
            with client.stream("POST", CHAT_URL, headers={
                "Authorization": "Bearer " + os.environ["OPENROUTER_API_KEY"],
            }, json={
                "model": os.environ.get("OPENROUTER_MODEL", "google/gemini-3.5-flash-lite"),
                "messages": provider_history,
                "tools": tools,
                "provider": {"require_parameters": True},
                "stream": True,
            }) as response:
                response.raise_for_status()
                for line in response.iter_lines():
                    # OpenRouter sends JSON data lines and SSE keepalive comments.
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        completed = True
                        break
                    event = json.loads(data)
                    if event.get("error"):
                        raise RuntimeError("OpenRouter generation failed")
                    for choice in event.get("choices", []):
                        if choice.get("finish_reason") == "error":
                            raise RuntimeError("OpenRouter generation failed")
                        delta = choice.get("delta") or {}
                        if delta.get("content"):
                            text_parts.append(delta["content"])
                            delivered = True
                            yield delta["content"]
                        # Gemini signatures and other providers' reasoning blocks
                        # must be replayed intact, never shown as reply text.
                        reasoning_details.extend(delta.get("reasoning_details") or [])
                        for fragment in delta.get("tool_calls") or []:
                            index = fragment["index"]
                            if index not in calls:
                                calls[index] = {"id": "", "type": "function", "function": {
                                    "name": "", "arguments": "",
                                }}
                            call = calls[index]
                            if fragment.get("id"):
                                call["id"] = fragment["id"]
                            function = fragment.get("function") or {}
                            for field in ("name", "arguments"):
                                call["function"][field] += function.get(field) or ""
            if not completed:
                raise RuntimeError("OpenRouter stream ended before completion")
            if not calls:
                if not text_parts and not delivered:
                    raise RuntimeError("OpenRouter returned no reply")
                final_assistant: dict[str, Any] = {"role": "assistant", "content": "".join(text_parts)}
                if reasoning_details:
                    final_assistant["reasoning_details"] = reasoning_details
                provider_history.append(final_assistant)
                if on_complete:
                    on_complete(provider_history[start:])
                return

            tool_calls = [calls[index] for index in sorted(calls)]
            for call in tool_calls:
                # The model sometimes streams a name with stray whitespace, e.g. " lookup_term".
                call["function"]["name"] = call["function"]["name"].strip()
            assistant: dict[str, Any] = {"role": "assistant", "content": "".join(text_parts) or None,
                         "tool_calls": tool_calls}
            if reasoning_details:
                assistant["reasoning_details"] = reasoning_details
            provider_history.append(assistant)
            allowed = budget.plan_round([call["function"]["name"] for call in tool_calls])
            for call, may_run in zip(tool_calls, allowed):
                if not call["id"] or not call["function"]["name"]:
                    raise RuntimeError("OpenRouter returned an incomplete tool call")
                function = call["function"]
                arguments = json.loads(function["arguments"])
                if not isinstance(arguments, dict):
                    raise RuntimeError("OpenRouter returned invalid tool arguments")
                if may_run:
                    yield {"type": "tool", "name": function["name"], "arguments": arguments}
                    result, display = split_display(function["name"], execute_tool(
                        function["name"], arguments, db_path=db_path,
                        user_db_path=user_db_path, session_token=session_token,
                        **planner_context,
                    ), shown_ids)
                    if display:
                        delivered = True
                        yield display
                    result = {**result, "retrieved_at": datetime.now(timezone.utc).isoformat()}
                else:
                    result = BUDGET_SPENT
                provider_history.append({"role": "tool", "tool_call_id": call["id"],
                                "content": json.dumps(result)})
