"""The calendar the prompt gives the model, so relative semester names resolve without guessing."""
import sqlite3
from datetime import date
from unittest.mock import patch

from server.llm import prompt

TERMS = [
    {"term": "2268", "term_name": "Fall, 2026", "first_day": "2026-08-24", "last_day": "2026-12-04"},
    {"term": "2272", "term_name": "Spring, 2027", "first_day": "2027-01-18", "last_day": "2027-04-30"},
]


def note(today, terms=TERMS):
    with patch.object(prompt.catalog_store, "list_term_dates", return_value=terms):
        return prompt.calendar_note("catalog.db", today)


def test_marks_the_semester_in_session_and_the_next_one():
    text = note(date(2026, 11, 4))
    assert "today is Wednesday, November 4, 2026" in text
    assert "- Fall 2026: term ID 2268, classes Aug 24, 2026 to Dec 4, 2026, in session now" in text
    assert "- Spring 2027: term ID 2272, classes Jan 18, 2027 to Apr 30, 2027, upcoming" in text
    assert '"Next semester" is the first one listed that has not started yet.' in text


def test_between_semesters_the_past_one_is_over():
    text = note(date(2026, 12, 20))
    assert "Dec 4, 2026, over" in text
    assert "Apr 30, 2027, upcoming" in text


def test_term_without_sections_has_unknown_dates():
    text = note(date(2026, 11, 4), [{"term": "2274", "term_name": "Summer, 2027", "first_day": None, "last_day": None}])
    assert "- Summer 2027: term ID 2274, dates unknown" in text


def test_unreadable_catalog_still_gives_the_date():
    with patch.object(prompt.catalog_store, "list_term_dates", side_effect=sqlite3.OperationalError("missing")):
        text = prompt.calendar_note("missing.db", date(2026, 11, 4))
    assert text == "Calendar: today is Wednesday, November 4, 2026. Use lookup_term to find semester IDs."


def test_system_instruction_ends_with_the_calendar():
    with patch.object(prompt.catalog_store, "list_term_dates", return_value=TERMS):
        text = prompt.system_instruction("catalog.db", date(2026, 11, 4))
    assert text.startswith(prompt.SYSTEM_INSTRUCTION)
    assert "term ID 2272" in text


def test_reads_real_term_dates():
    rows = prompt.catalog_store.list_term_dates("database/course_advising.db")
    assert {"term", "term_name", "first_day", "last_day"} <= set(rows[0])
