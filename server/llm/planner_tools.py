"""Planner tool declarations and strict, request-scoped dispatch."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, StrictStr, ValidationError, field_validator


class EmptyArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("*", check_fields=False)
    @classmethod
    def nonblank(cls, value):
        if isinstance(value, str):
            value = value.strip()
            if not value:
                raise ValueError("Must not be blank")
        return value


class CourseArguments(EmptyArguments):
    course_id: StrictStr = Field(min_length=1, max_length=200)


class MoveArguments(CourseArguments):
    slot: Literal["week", "alternative"]


class SectionArguments(CourseArguments):
    section: StrictStr = Field(min_length=1, max_length=80)


class ShowArguments(EmptyArguments):
    term: StrictStr | None = Field(default=None, min_length=1, max_length=80)


class AddArguments(EmptyArguments):
    code: StrictStr = Field(min_length=1, max_length=40)
    term: StrictStr = Field(min_length=1, max_length=80)
    course_id: StrictStr | None = Field(default=None, min_length=1, max_length=200)
    section: StrictStr | None = Field(default=None, min_length=1, max_length=80)
    slot: Literal["week", "alternative"] | None = None


ID = {"type": "string", "description": "Exact course_id returned by get_plan; identifies one course in one term."}
TERM = {"type": "string", "description": "Exact semester label returned by get_plan, such as Fall 2026."}
SLOT = {"type": "string", "enum": ["week", "alternative"]}


def declaration(name, description, properties, required=()):
    return {"name": name, "description": description,
            "parameters_json_schema": {"type": "object", "properties": properties,
                                       "required": list(required), "additionalProperties": False}}


PLANNER_DECLARATIONS = [
    declaration("get_plan", "Read the student's current planner across all terms, including manual changes, alternatives, sections, and schedule conflicts. Read before editing; never infer the plan from chat history.", {}),
    declaration("add_to_plan", "Add one database-backed course to the student's planner. Use only when the student asks to plan/save it. Defaults to the week until four courses, then alternatives; set slot to honor an explicit destination. Omitted section picks a compatible section when possible. Does not register the student.",
                {"code": {"type": "string"}, "term": {"type": "string", "description": "Database term ID from the calendar or lookup_term."},
                 "course_id": {"type": "string", "description": "Optional. Catalog course_id from lookup_course, or the exact listing ID returned by add_to_plan when it found multiple matches."},
                 "section": {"type": "string"}, "slot": SLOT}, ("code", "term")),
    declaration("move_in_plan", "Move a planned course between the week/calendar and alternatives without removing it from the plan. Keeps the section. Alternatives are backups off the calendar; adding to the week may expose conflicts.",
                {"course_id": ID, "slot": SLOT}, ("course_id", "slot")),
    declaration("remove_from_plan", "Remove one course entirely from the student's plan. Use move_in_plan instead when the student wants to keep it as an alternative.", {"course_id": ID}, ("course_id",)),
    declaration("choose_plan_section", "Change a planned course to a section listed in get_plan. Updates calendar times and conflict checks. Preserves whether it is on the week or an alternative.",
                {"course_id": ID, "section": {"type": "string"}}, ("course_id", "section")),
    declaration("show_plan", "Open the planner, optionally switching to a term already in the plan. Omit term to use the current term. Can also open an empty plan.", {"term": TERM}),
    declaration("hide_plan", "Close the planner panel without removing any courses.", {}),
    declaration("show_plan_course", "Open the planner on this course's term and show its details card.", {"course_id": ID}, ("course_id",)),
]

PLANNER_MODELS = {"get_plan": EmptyArguments, "add_to_plan": AddArguments, "move_in_plan": MoveArguments,
                  "remove_from_plan": CourseArguments, "choose_plan_section": SectionArguments,
                  "show_plan": ShowArguments, "hide_plan": EmptyArguments, "show_plan_course": CourseArguments}


def execute_planner_tool(name, arguments, *, planner, db_path):
    if planner is None:
        return {"status": "planner_unavailable", "message": "No planner state was supplied by this client; do not claim to have read or edited its plan."}
    try:
        args = PLANNER_MODELS[name].model_validate(arguments)
    except ValidationError:
        return {"status": "invalid_arguments", "message": "Use only the declared arguments and IDs from get_plan."}
    return planner.run(name, args, db_path)
