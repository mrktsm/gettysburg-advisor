"""Course tool schema and application-controlled dispatch."""
import logging
import sqlite3
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, StrictStr, ValidationError, field_validator
from server.services.course_cards import MAX_CARDS, TAGS, build_course_cards
from server.services.course_lookup import get_course_details
from server.services.course_search import search_courses
from server.services.knowledge_search import search_knowledge
from server.services.schedule_check import check_schedule
from server.services.term_lookup import get_term_matches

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

SEARCH_COURSES_DECLARATION = {
    "name": "search_courses",
    "description": "Find courses with sections in a term, to build a list of options. Combine filters to narrow the list; at least one filter is required. Returns up to 20 matches with titles, open seats, and Gettysburg Curriculum tags.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "term": {"type": "string", "description": "Database term ID returned by lookup_term."},
            "subject": {"type": "string", "description": "Department code, such as CS or ECON."},
            "query": {"type": "string", "description": "Words that must all appear in the title or description, such as machine learning."},
            "curriculum": {"type": "string", "description": "Gettysburg Curriculum tag code or name, such as GQR or quantitative reasoning."},
            "level": {"type": "string", "description": "Course level by hundreds, such as 100 or 200."},
        },
        "required": ["term"],
        "additionalProperties": False,
    },
}

SHOW_COURSES_DECLARATION = {
    "name": "show_courses",
    "description": f"Show the student a list of courses as interactive cards under your reply. Course facts come from the database; you supply only why each course fits and what it counts toward. Use after lookup_course or search_courses, for 1 to {MAX_CARDS} courses, in the order you recommend them.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "term": {"type": "string", "description": "Database term ID returned by lookup_term."},
            "courses": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_CARDS,
                "items": {
                    "type": "object",
                    "properties": {
                        "code": {"type": "string", "description": "Course code, such as CS 216."},
                        "reason": {"type": "string", "description": "One sentence, addressed to the student, on why this course fits them."},
                        "tag": {"type": "string", "enum": list(TAGS), "description": "What the course counts toward for this student. Omit when unsure. Gen ed requires a Gettysburg Curriculum tag."},
                    },
                    "required": ["code", "reason"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["term", "courses"],
        "additionalProperties": False,
    },
}

SEARCH_KNOWLEDGE_DECLARATION = {
    "name": "search_knowledge",
    "description": (
        "Semantic search over official program requirement text, course "
        "descriptions, and Gettysburg Curriculum / checksheet rules. Use for "
        "what a course is about, majors, minors, graduation, and curriculum "
        "questions. Do not use for seats, sections, times, open/closed, or "
        "waitlist alone — use lookup_course / search_courses for those. Pass "
        "a short meaningful query; you may add brief conversation context "
        "(e.g. 'Mathematics minor requirements'). Do not add site:, OR/AND "
        "operators, or college/degree fluff. If hits look irrelevant, retry "
        "once with a simpler topic query before saying nothing relevant was "
        "found."
    ),
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": (
                    "Short meaningful search text about the program, course "
                    "topic, or curriculum. May include brief context from "
                    "earlier turns; avoid SEO operators and fluff."
                ),
            },
        },
        "required": ["query"],
        "additionalProperties": False,
    },
}

MAX_CHECKED_SECTIONS = 8

CHECK_SCHEDULE_DECLARATION = {
    "name": "check_schedule",
    "description": f"Check whether specific sections meet at the same time in a term. The answer is computed from the catalog's meeting times, not estimated: use it whenever the student asks if courses fit together or clash, or before you say a set of sections works. Give 2 to {MAX_CHECKED_SECTIONS} sections with their section letters from lookup_course.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "term": {"type": "string", "description": "Database term ID returned by lookup_term."},
            "sections": {
                "type": "array",
                "minItems": 2,
                "maxItems": MAX_CHECKED_SECTIONS,
                "items": {
                    "type": "object",
                    "properties": {
                        "code": {"type": "string", "description": "Course code, such as CS 221."},
                        "section": {"type": "string", "description": "Section letter, such as A."},
                    },
                    "required": ["code", "section"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["term", "sections"],
        "additionalProperties": False,
    },
}

TOOL_DECLARATIONS = [LOOKUP_COURSE_DECLARATION, LOOKUP_TERM_DECLARATION,
                     SEARCH_COURSES_DECLARATION, SHOW_COURSES_DECLARATION,
                     SEARCH_KNOWLEDGE_DECLARATION, CHECK_SCHEDULE_DECLARATION]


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



class SearchArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: StrictStr
    subject: Optional[StrictStr] = None
    query: Optional[StrictStr] = None
    curriculum: Optional[StrictStr] = None
    level: Optional[StrictStr] = None


class CoursePick(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: StrictStr
    reason: StrictStr = Field(max_length=300)
    tag: Optional[Literal[TAGS]] = None

    @field_validator("code", "reason")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


class ShowArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: StrictStr
    courses: list[CoursePick] = Field(min_length=1, max_length=MAX_CARDS)


class SectionPick(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: StrictStr
    section: StrictStr

    @field_validator("code", "section")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


class CheckArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: StrictStr
    sections: list[SectionPick] = Field(min_length=2, max_length=MAX_CHECKED_SECTIONS)


TOOLS = {
    "lookup_course": (LookupArguments, lambda a, db: get_course_details(a.code, a.term, db_path=db),
                      "Supply a term ID or semester name."),
    "lookup_term": (TermArguments, lambda a, db: get_term_matches(a.query, db_path=db),
                    "Supply a term ID or semester name."),
    "search_courses": (SearchArguments, lambda a, db: search_courses(
        a.term, subject=a.subject, query=a.query, curriculum=a.curriculum, level=a.level, db_path=db),
        "Supply a term ID and at least one filter; level is a hundreds level such as 200."),
    "show_courses": (ShowArguments, lambda a, db: build_course_cards(
        a.term, [pick.model_dump() for pick in a.courses], db_path=db),
        f"Supply a term ID and 1 to {MAX_CARDS} courses, each with a code and a reason."),
    "search_knowledge": (TermArguments, lambda a, db: search_knowledge(a.query),
        "Supply a nonblank query about programs, courses, or curriculum."),
    "check_schedule": (CheckArguments, lambda a, db: check_schedule(
        a.term, [pick.model_dump() for pick in a.sections], db_path=db),
        f"Supply a term ID and 2 to {MAX_CHECKED_SECTIONS} sections, each with a course code and section letter."),
}


def execute_tool(name, arguments, *, db_path):
    if name not in TOOLS:
        return {"status": "unknown_tool", "message": "Unsupported tool."}
    model, run, hint = TOOLS[name]
    try:
        args = model.model_validate(arguments)
    except ValidationError:
        if name in {"lookup_course", "lookup_term"}:
            return {"status": "invalid_arguments", "message": "Supply only the required nonblank string arguments."}
        return {"status": "invalid_arguments", "message": hint}
    try:
        return run(args, db_path)
    except ValueError:
        return {"status": "invalid_arguments", "message": hint}
    except sqlite3.Error:
        logger.exception("Course tool failed")
        return {"status": "data_unavailable", "message": "Course data is temporarily unavailable."}


def split_display(name, result):
    """Separate what the student sees from what the model reads.

    show_courses cards go to the client as a `courses` event; the model only
    learns which courses were shown, so it doesn't repeat the cards in prose.
    """
    if name != "show_courses" or not result.get("cards"):
        return result, None
    event = {"type": "courses", "courses": result["cards"]}
    summary = {key: value for key, value in result.items() if key != "cards"}
    summary["shown"] = [card["code"] for card in result["cards"]]
    return summary, event
