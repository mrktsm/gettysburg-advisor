"""Course tool schema and application-controlled dispatch."""
import logging
import sqlite3
from pydantic import BaseModel, ConfigDict, StrictStr, ValidationError, field_validator
from backend.services.course_lookup import get_course_details
from backend.services.term_lookup import get_term_matches

logger = logging.getLogger(__name__)
LOOKUP_COURSE_DECLARATION = {
    "name": "lookup_course",
    "description": "Return all exact-code course matches, prerequisites, and sections for a known database term ID. Never invent IDs or silently select among multiple matches.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "code": {"type": "string", "description": "Course code, such as CS 440."},
            "term": {"type": "string", "description": "Database term ID supplied by the user or returned by lookup_term."},
        },
        "required": ["code", "term"],
        "additionalProperties": False,
    },
}

LOOKUP_TERM_DECLARATION = {
    "name": "lookup_term",
    "description": "Resolve a semester name such as Fall 2026 to database term IDs. Returns all matches; ask the user to choose if ambiguous. Never invent an ID.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {"query": {"type": "string", "description": "Semester name, partial name, or term ID."}},
        "required": ["query"],
        "additionalProperties": False,
    },
}


class TermArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: StrictStr

    @field_validator("query")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value

class LookupArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: StrictStr
    term: StrictStr

    @field_validator("code", "term")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


def execute_tool(name, arguments, *, db_path):
    if name not in {"lookup_course", "lookup_term"}:
        return {"status": "unknown_tool", "message": "Unsupported tool."}
    try:
        args = (LookupArguments if name == "lookup_course" else TermArguments).model_validate(arguments)
    except ValidationError:
        return {"status": "invalid_arguments", "message": "Supply only the required nonblank string arguments."}
    try:
        if isinstance(args, TermArguments):
            return get_term_matches(args.query, db_path=db_path)
        return get_course_details(args.code, args.term, db_path=db_path)
    except ValueError:
        return {"status": "invalid_arguments", "message": "Supply a term ID or semester name."}
    except sqlite3.Error:
        logger.exception("Course tool failed")
        return {"status": "data_unavailable", "message": "Course data is temporarily unavailable."}
