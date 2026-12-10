"""Course tool schema and application-controlled dispatch."""
import logging
import sqlite3
from datetime import datetime, timezone
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, StrictStr, ValidationError, field_validator
from server.services import intake as intake_service
from server.services.intake import ALLOWED_CLASS_YEARS, ALLOWED_STATUSES, DEFAULT_STATUS
from server.services.course_cards import MAX_CARDS, TAGS, build_course_cards, build_plan_additions, build_plan_removals
from server.services.course_lookup import get_course_details
from server.services.course_search import search_courses
from server.services.knowledge_search import search_knowledge
from server.services.schedule_check import check_schedule
from server.services.term_lookup import get_term_matches
from server.llm.planner_tools import PLANNER_DECLARATIONS, PLANNER_MODELS, execute_planner_tool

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

LOOKUP_PROGRAM_DECLARATION = {
    "name": "lookup_program",
    "description": (
        "Resolve a major or minor name, however the student said it, to its exact catalog "
        "name(s) — required before update_profile's majors/minors, and before telling the "
        "student whether a program is offered. Returns every match; ask the student to choose "
        "if more than one comes back (e.g. a BA vs BS track of the same subject). Never invent "
        "or guess a catalog spelling."
    ),
    "parameters_json_schema": {
        "type": "object",
        "properties": {"query": {"type": "string", "description": "Major or minor name, however the student said it."}},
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
    "description": f"Show the student a list of courses as interactive cards under your reply. Course facts come from the database; you supply only why each course fits, what it counts toward, and whether the student is eligible. Use after lookup_course or search_courses, for 1 to {MAX_CARDS} courses, in the order you recommend them.",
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
                        "eligible": {"type": "boolean", "description": "Whether the student currently qualifies for this course: its prerequisites are satisfied by their completed/in-progress courses, its text allows a permission/consent alternate path, or it has none. Partially satisfied does not count as eligible."},
                        "ineligible_reason": {"type": "string", "description": "Required when eligible is false: the specific missing prerequisite(s), in one short phrase."},
                    },
                    "required": ["code", "reason", "eligible"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["term", "courses"],
        "additionalProperties": False,
    },
}

SHOW_COURSE_CARD_DECLARATION = {
    "name": "show_course_card",
    "description": (
        "Show the student exactly one course as a single interactive card under your reply — use "
        "this instead of show_courses when the student asks about, or expresses interest in, one "
        "specific named course (for example 'what does CS216 teach about', or 'I'm interested in "
        "this course'), not when recommending a batch. This path is not pre-filtered the way "
        "show_courses is, so an ineligible course can and should still be shown here — set eligible "
        "accordingly rather than withholding the card. Course facts come from the database; you "
        "supply only the reason, what it counts toward, and eligibility. Use after lookup_course or "
        "search_courses."
    ),
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "term": {"type": "string", "description": "Database term ID returned by lookup_term."},
            "code": {"type": "string", "description": "Course code, such as CS 216."},
            "reason": {"type": "string", "description": "One sentence, addressed to the student: why it fits them if they expressed interest, or a one-sentence factual summary if they only asked what it's about."},
            "tag": {"type": "string", "enum": list(TAGS), "description": "Optional. What the course counts toward for this student. Omit when unsure. Gen ed requires a Gettysburg Curriculum tag."},
            "eligible": {"type": "boolean", "description": "Whether the student currently qualifies — same rule as show_courses. Partially satisfied does not count as eligible."},
            "ineligible_reason": {"type": "string", "description": "Required when eligible is false: the specific missing prerequisite(s), in one short phrase."},
        },
        "required": ["term", "code", "reason", "eligible"],
        "additionalProperties": False,
    },
}

ADD_TO_PLAN_DECLARATION = {
    "name": "add_to_plan",
    "description": f"Add courses to the student's plan (their planner) on their screen. Call it only when the student asks to add, save, or put courses in their plan, planner, or schedule, for 1 to {MAX_CARDS} courses: the ones they name, or the ones you showed them that they mean. Course facts come from the database, and courses already in the plan are left as they are. Do not use it to suggest courses; use show_courses for that.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "term": {"type": "string", "description": "Database term ID of the semester the courses are for."},
            "courses": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_CARDS,
                "items": {
                    "type": "object",
                    "properties": {
                        "code": {"type": "string", "description": "Course code, such as CS 216."},
                        "reason": {"type": "string", "description": "Optional. One sentence, addressed to the student, on why this course fits them; reuse the one you gave when you showed it."},
                        "tag": {"type": "string", "enum": list(TAGS), "description": "Optional. What the course counts toward for this student. Gen ed requires a Gettysburg Curriculum tag."},
                    },
                    "required": ["code"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["term", "courses"],
        "additionalProperties": False,
    },
}

REMOVE_FROM_PLAN_DECLARATION = {
    "name": "remove_from_plan",
    "description": (
        f"Remove courses from the student's plan (their planner) on their screen. Call it only "
        f"when the student asks to remove, drop, or take a course off their plan, planner, or "
        f"schedule, for 1 to {MAX_CARDS} courses. If a named course turns out not to be on their "
        f"plan, say so plainly rather than claiming it was removed."
    ),
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "term": {"type": "string", "description": "Database term ID of the semester the courses are planned for."},
            "codes": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_CARDS,
                "items": {"type": "string", "description": "Course code, such as CS 216."},
            },
        },
        "required": ["term", "codes"],
        "additionalProperties": False,
    },
}

SEARCH_KNOWLEDGE_DECLARATION = {
    "name": "search_knowledge",
    "description": (
        "Semantic search over official program requirement text, course "
        "descriptions, Gettysburg Curriculum / checksheet rules, and short "
        "Wikipedia explanations of concepts that courses teach (hash table, "
        "recursion, Turing machine). Use for what a course is about, what a "
        "course topic or concept means, majors, minors, graduation, and "
        "curriculum questions. Do not use for seats, sections, times, open/closed, or "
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

UPDATE_PROFILE_DECLARATION = {
    "name": "update_profile",
    "description": (
        "Save something new the student told you about themselves to their saved profile: a "
        "declared or intended major or minor, an interest, their class year, or a course they "
        "say they've completed or are currently taking. Call it only when the student states "
        "this about themselves directly — never infer it from what they ask about, or from a "
        "course they're just discussing or that you recommended. Every field is optional; "
        "include only what's new. Majors and minors added here must be the exact catalog name "
        "from a lookup_program result earlier in this conversation — never invent or guess a "
        "spelling; look it up first, and if it comes back ambiguous (e.g. a BA vs BS track), "
        "ask the student which one before calling this. Majors, minors, and interests are added "
        "to what's already saved, never replacing or removing an existing one. For a course, "
        "course_id must come from a lookup_course result earlier in this conversation — never "
        "invent one; look the course up first if you don't already have it. If there is no "
        "saved profile yet, this call creates the first one from whatever the student has told "
        "you — class_year is optional just like every other field; include it if you have it, "
        "but never hold off calling this, or ask for it, just to get one."
    ),
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "class_year": {"type": "string", "enum": list(ALLOWED_CLASS_YEARS)},
            "majors": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "program": {"type": "string", "description": "Exact catalog name, from a lookup_program result."},
                        "status": {"type": "string", "enum": list(ALLOWED_STATUSES), "description": "Omit for declared."},
                    },
                    "required": ["program"],
                    "additionalProperties": False,
                },
            },
            "minors": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "program": {"type": "string", "description": "Exact catalog name, from a lookup_program result."},
                        "status": {"type": "string", "enum": list(ALLOWED_STATUSES), "description": "Omit for declared."},
                    },
                    "required": ["program"],
                    "additionalProperties": False,
                },
            },
            "interests": {"type": "array", "items": {"type": "string"}},
            "courses": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "course_id": {"type": "string", "description": "From a lookup_course result this conversation; never invented."},
                        "code": {"type": "string", "description": "Course code, such as CS 111."},
                        "status": {"type": "string", "enum": ["completed", "current"]},
                    },
                    "required": ["course_id", "code", "status"],
                    "additionalProperties": False,
                },
            },
        },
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

TOOL_DECLARATIONS = [LOOKUP_COURSE_DECLARATION, LOOKUP_TERM_DECLARATION, LOOKUP_PROGRAM_DECLARATION,
                     SEARCH_COURSES_DECLARATION, SHOW_COURSES_DECLARATION, SHOW_COURSE_CARD_DECLARATION,
                     ADD_TO_PLAN_DECLARATION, REMOVE_FROM_PLAN_DECLARATION, SEARCH_KNOWLEDGE_DECLARATION,
                     UPDATE_PROFILE_DECLARATION, CHECK_SCHEDULE_DECLARATION]


def tool_declarations(*, planner_enabled=False):
    if not planner_enabled:
        return TOOL_DECLARATIONS
    return [declaration for declaration in TOOL_DECLARATIONS if declaration["name"] not in PLANNER_MODELS] + PLANNER_DECLARATIONS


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
    eligible: bool
    ineligible_reason: Optional[StrictStr] = Field(default=None, max_length=200)

    @field_validator("code", "reason")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


class PlanPick(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: StrictStr
    reason: Optional[StrictStr] = Field(default=None, max_length=300)
    tag: Optional[Literal[TAGS]] = None

    @field_validator("code")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


class AddToPlanArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: StrictStr
    courses: list[PlanPick] = Field(min_length=1, max_length=MAX_CARDS)


class ShowArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: StrictStr
    courses: list[CoursePick] = Field(min_length=1, max_length=MAX_CARDS)


class ShowCourseCardArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: StrictStr
    code: StrictStr
    reason: StrictStr = Field(max_length=300)
    tag: Optional[Literal[TAGS]] = None
    eligible: bool
    ineligible_reason: Optional[StrictStr] = Field(default=None, max_length=200)

    @field_validator("code", "reason")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


class RemoveFromPlanArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: StrictStr
    codes: list[StrictStr] = Field(min_length=1, max_length=MAX_CARDS)

    @field_validator("codes")
    @classmethod
    def nonblank(cls, value):
        if any(not code.strip() for code in value):
            raise ValueError("Must not be blank")
        return value


class ProgramUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    program: StrictStr
    status: Literal[ALLOWED_STATUSES] = DEFAULT_STATUS

    @field_validator("program")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


class CourseStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    course_id: StrictStr
    code: StrictStr
    status: Literal["completed", "current"]

    @field_validator("course_id", "code")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value


class UpdateProfileArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    class_year: Optional[Literal[ALLOWED_CLASS_YEARS]] = None
    majors: list[ProgramUpdate] = Field(default_factory=list)
    minors: list[ProgramUpdate] = Field(default_factory=list)
    interests: list[StrictStr] = Field(default_factory=list)
    courses: list[CourseStatusUpdate] = Field(default_factory=list)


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
    "lookup_program": (TermArguments, lambda a, db: intake_service.get_program_matches(a.query),
                       "Supply a nonblank major or minor name."),
    "search_courses": (SearchArguments, lambda a, db: search_courses(
        a.term, subject=a.subject, query=a.query, curriculum=a.curriculum, level=a.level, db_path=db),
        "Supply a term ID and at least one filter; level is a hundreds level such as 200."),
    "show_courses": (ShowArguments, lambda a, db: build_course_cards(
        a.term, [pick.model_dump() for pick in a.courses], db_path=db),
        f"Supply a term ID and 1 to {MAX_CARDS} courses, each with a code, a reason, and eligible."),
    "show_course_card": (ShowCourseCardArguments, lambda a, db: build_course_cards(
        a.term, [{"code": a.code, "reason": a.reason, "tag": a.tag,
                  "eligible": a.eligible, "ineligible_reason": a.ineligible_reason}],
        db_path=db, require_offered=False),
        "Supply a term ID, a course code, a reason, and eligible."),
    "add_to_plan": (AddToPlanArguments, lambda a, db: build_plan_additions(
        a.term, [pick.model_dump() for pick in a.courses], db_path=db),
        f"Supply a term ID and 1 to {MAX_CARDS} courses, each with a code."),
    "remove_from_plan": (RemoveFromPlanArguments, lambda a, db: build_plan_removals(
        a.term, a.codes, db_path=db),
        f"Supply a term ID and 1 to {MAX_CARDS} course codes."),
    "search_knowledge": (TermArguments, lambda a, db: search_knowledge(a.query),
        "Supply a nonblank query about programs, courses, or curriculum."),
    "check_schedule": (CheckArguments, lambda a, db: check_schedule(
        a.term, [pick.model_dump() for pick in a.sections], db_path=db),
        f"Supply a term ID and 2 to {MAX_CHECKED_SECTIONS} sections, each with a course code and section letter."),
}


UPDATE_PROFILE_HINT = "Supply only class_year, majors, minors, interests, and courses, each in the shape described."


def _execute_update_profile(arguments, *, catalog_db_path, user_db_path, session_token):
    """The `update_profile` tool's own dispatch — separate from the generic
    `TOOLS` table below since it needs the session's own token and
    `user_data.db` path, not just the read-only catalog `db_path` every
    other tool takes.
    """
    if not session_token or not user_db_path:
        return {"status": "no_session", "message": "No active session, so nothing could be saved."}
    try:
        args = UpdateProfileArguments.model_validate(arguments)
    except ValidationError:
        return {"status": "invalid_arguments", "message": UPDATE_PROFILE_HINT}
    try:
        result = intake_service.apply_profile_update(
            db_path=user_db_path,
            token=session_token,
            catalog_db_path=catalog_db_path,
            now=datetime.now(timezone.utc).isoformat(),
            class_year=args.class_year,
            majors=[m.model_dump() for m in args.majors],
            minors=[m.model_dump() for m in args.minors],
            interests=args.interests,
            courses=[c.model_dump() for c in args.courses],
        )
    except sqlite3.Error:
        logger.exception("Profile update tool failed")
        return {"status": "data_unavailable", "message": "The profile is temporarily unavailable."}
    if result["status"] != "ok":
        return {"status": "error", "reason": result.get("reason"), "message": result.get("message") or "Could not update the profile."}
    return {"status": "ok", "profile": result["profile"]}


def execute_tool(name, arguments, *, db_path, user_db_path=None, session_token=None, planner=None):
    if name == "update_profile":
        return _execute_update_profile(arguments, catalog_db_path=db_path, user_db_path=user_db_path, session_token=session_token)
    if name in PLANNER_MODELS and (planner is not None or name not in TOOLS):
        try:
            return execute_planner_tool(name, arguments, planner=planner, db_path=db_path)
        except sqlite3.Error:
            logger.exception("Planner course lookup failed")
            return {"status": "data_unavailable", "message": "Course data is temporarily unavailable."}
        except ValueError:
            return {"status": "invalid_arguments", "message": "Use a valid course code, term, and listed section."}
    if name not in TOOLS:
        return {"status": "unknown_tool", "message": "Unsupported tool."}
    model, run, hint = TOOLS[name]
    try:
        args = model.model_validate(arguments)
    except ValidationError:
        if name in {"lookup_course", "lookup_term", "lookup_program"}:
            return {"status": "invalid_arguments", "message": "Supply only the required nonblank string arguments."}
        return {"status": "invalid_arguments", "message": hint}
    try:
        return run(args, db_path)
    except ValueError:
        return {"status": "invalid_arguments", "message": hint}
    except sqlite3.Error:
        logger.exception("Course tool failed")
        return {"status": "data_unavailable", "message": "Course data is temporarily unavailable."}


# Tools whose cards go to the client as an event instead of to the model: what the event is called,
# and what the model is told it did.
DISPLAY_EVENTS = {
    "show_courses": ("courses", "shown"),
    "show_course_card": ("course_card", "shown"),
    "add_to_plan": ("plan", "added"),
}


def split_display(name, result, shown_ids=None):
    """Separate what the student sees from what the model reads.

    show_courses cards go to the client as a `courses` event, and add_to_plan cards as a `plan`
    event the client puts in the planner. The model only learns which courses were shown or
    added, so it doesn't repeat the cards in prose.

    `shown_ids` is the cards already shown in this reply. A card in it is not shown again, in the
    same semester or another: a student takes a course once, and the model, which cannot see its
    own cards, sometimes asks for the same list twice. It is told which were left out.

    `update_profile` gets its own short-circuit here too: a successful call's full updated
    profile goes to the client as a `profile` event (so "My Profile" and the plan's
    recommendations reflect it immediately, no reload needed), while the model is told only
    that it succeeded — never the whole profile back, so it isn't tempted to repeat it in prose.
    """
    if result.get("_display"):
        return {key: value for key, value in result.items() if key != "_display"}, result["_display"]
    if name == "update_profile":
        if result.get("status") != "ok" or "profile" not in result:
            return result, None
        summary = {
            "status": "ok",
            "note": ("The student's profile was updated. Confirm in one short sentence exactly what "
                      "you just saved with update_profile — do not restate the whole profile."),
        }
        return summary, {"type": "profile", "profile": result["profile"]}
    if name == "remove_from_plan":
        if result.get("status") != "ok" or not result.get("removed"):
            return result, None
        summary = {key: value for key, value in result.items() if key != "removed"}
        summary["removed"] = [item["code"] for item in result["removed"]]
        summary["note"] = ("These were removed from the student's plan on their screen. Confirm in one "
                           "sentence exactly which courses were removed, and do not list their details.")
        return summary, {"type": "plan_removed", "courses": result["removed"]}
    if name not in DISPLAY_EVENTS or not result.get("cards"):
        return result, None
    event_type, verb = DISPLAY_EVENTS[name]
    cards, repeated = result["cards"], []
    if name == "show_courses" and shown_ids is not None:
        fresh = []
        for card in cards:
            card_id = card.get("id") or card["code"]
            term = card.get("term")
            listing_id = card_id.removesuffix(f"-{term}") if term else card_id
            if card_id in shown_ids or listing_id in shown_ids:
                repeated.append(card["code"])
            else:
                fresh.append(card)
                shown_ids.add(listing_id)
        cards = fresh
    summary = {key: value for key, value in result.items() if key != "cards"}
    if repeated:
        summary["already_shown"] = repeated
        summary["note"] = ("Those were already shown to the student earlier in this conversation (or already in "
                           "this reply), so they were not shown again. A student takes a course once, so each one "
                           "belongs under a single semester. Do not call show_courses again for them; search more "
                           "broadly for different courses instead, and only finish your reply once you've actually "
                           "tried that.")
    if not cards:
        summary["status"] = "already_shown"
        return summary, None
    event = {"type": event_type, "courses": cards}
    summary[verb] = [card["code"] for card in cards]
    if name == "add_to_plan":
        summary["note"] = ("These were sent to the student's plan on their screen. The plan keeps a course only "
                           "once, so it may skip one it already has and tells the student itself. Confirm in one "
                           "sentence exactly the courses listed under added, and do not list their details.")
    return summary, event
