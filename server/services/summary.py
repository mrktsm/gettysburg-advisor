"""Advising summary: what the model extracted from a chat, checked against the catalog.

The model supplies what was said (the student's own claims, why a course came up, open
questions). Course titles, prerequisites, and whether a course runs in a term come from the
database; a course the catalog does not list is reported, never shown as if it were real.
"""
import json
import os
from datetime import datetime, timezone
from pathlib import Path

from server.config import ROOT
from server.db import connect_readonly
from server.llm.summary_client import extract_summary
from server.services.course_cards import _requirements
from server.services.course_lookup import get_course_details
from server.services.term_lookup import get_term_matches

MIN_STUDENT_MESSAGES = 2
MIN_ASSISTANT_REPLIES = 2
TOO_LITTLE = "Chat a bit more before summarizing."
NOTES = [
    "Seat counts and sections come from scraped data and may be out of date.",
    "Prerequisites listed here do not establish that the student is eligible for a course.",
    "Items under 'Student reported' are the student's own statements and have not been verified.",
]


class TooLittleContent(ValueError):
    """The chat is too short to summarize."""


def has_enough_content(messages):
    students = sum(1 for message in messages if message.role == "user")
    replies = sum(1 for message in messages if message.role == "assistant")
    return students >= MIN_STUDENT_MESSAGES and replies >= MIN_ASSISTANT_REPLIES


def _term(query, db_path):
    """The one term a name such as 'Fall 2026' resolves to, or None."""
    if not query or not query.strip():
        return None
    try:
        result = get_term_matches(query, db_path=db_path)
    except ValueError:
        return None
    return result["matches"][0] if result["status"] == "ok" else None


def _catalog_listing(code, db_path):
    """A course's catalog facts without a term, shaped like a get_course_details match."""
    connection = connect_readonly(db_path)
    try:
        course = connection.execute(
            "SELECT * FROM courses WHERE code = ? COLLATE NOCASE ORDER BY course_id", (code,)).fetchone()
        if course is None:
            return None
        prerequisites = connection.execute(
            "SELECT * FROM course_prerequisites WHERE course_id = ? AND code = ?",
            (course["course_id"], course["code"])).fetchone()
        return {"course": dict(course), "prerequisites": dict(prerequisites) if prerequisites else None,
                "sections": None}
    finally:
        connection.close()


def _verified_course(mention, db_path):
    """Return (course entry, None) for a catalog course, or (None, code) when it is not listed."""
    code = " ".join(mention.code.upper().split())
    term = _term(mention.term, db_path)
    match, offered = None, None
    if term:
        found = get_course_details(code, term["term"], db_path=db_path)
        if found["matches"]:
            match = found["matches"][0]
            offered = any(m["sections"] for m in found["matches"])
    else:
        match = _catalog_listing(code, db_path)
    if match is None:
        return None, code
    prerequisites, _ = _requirements(match["prerequisites"] or {})
    return {
        "code": match["course"]["code"],
        "title": match["course"]["title"],
        "term": " ".join(term["term_name"].replace(",", " ").split()) if term else None,
        "offered_that_term": offered,
        "prerequisites": prerequisites,
        "status": mention.status,
        "why": mention.why.strip(),
    }, None


def _unmatched_completed(courses, db_path):
    """Completed courses the student listed that are not catalog codes, so the advisor can check them."""
    unmatched = []
    for text in courses:
        code = " ".join(text.upper().split())
        if code and _catalog_listing(code, db_path) is None and text not in unmatched:
            unmatched.append(text)
    return unmatched


def build_summary(messages, *, db_path, extract=None):
    """Return the summary dict for a chat. Raises TooLittleContent for a short chat.

    Provider failures raise whatever `extract` raises; database errors raise sqlite3.Error.
    """
    if not has_enough_content(messages):
        raise TooLittleContent(TOO_LITTLE)
    extraction = (extract or extract_summary)(messages)
    courses, not_in_catalog, seen = [], [], set()
    for mention in extraction.courses:
        entry, missing = _verified_course(mention, db_path)
        if missing:
            if missing not in not_in_catalog:
                not_in_catalog.append(missing)
        elif (entry["code"], entry["term"]) not in seen:
            seen.add((entry["code"], entry["term"]))
            courses.append(entry)
    summary = {
        "generated_at": datetime.now(timezone.utc).date().isoformat(),
        "overview": extraction.overview.strip(),
        "student_reported": extraction.student_reported.model_dump(),
        "completed_not_matched": _unmatched_completed(extraction.student_reported.completed_courses, db_path),
        "courses": courses,
        "courses_not_in_catalog": not_in_catalog,
        "topics": [topic.model_dump() for topic in extraction.topics],
        "open_questions": extraction.open_questions,
        "notes": NOTES,
    }
    save_for_testing(summary)
    return summary


def save_for_testing(summary):
    """Write each summary to logs/summaries/ so it can be inspected while the feature is built.

    Temporary: remove this and its call once the summary is settled. Set
    SUMMARY_SAVE_JSON=0 to turn it off meanwhile. logs/ is gitignored.
    """
    if os.environ.get("SUMMARY_SAVE_JSON", "1") == "0":
        return
    directory = Path(os.environ.get("SUMMARY_DUMP_DIR", "logs/summaries")).expanduser()
    directory = directory if directory.is_absolute() else ROOT / directory
    directory.mkdir(parents=True, exist_ok=True)
    name = datetime.now(timezone.utc).strftime("summary-%Y%m%d-%H%M%S-%f.json")
    (directory / name).write_text(json.dumps(summary, indent=2) + "\n")
