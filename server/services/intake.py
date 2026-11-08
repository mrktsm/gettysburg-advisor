"""Intake-profile validation and the single `update_profile` mutation path.

Every intake-saving entry point calls `update_profile` (AD-4) — structured so
Story 1.3 only adds courses onto this same path, never replaces it. Program
and subject catalogs are read directly from their JSON files, never through a
database connection — courses are the exception: Story 1.3 validates each
selected course against the real course catalog via `catalog_store.py`, the
first intake field checked against a database instead of a JSON file.
"""
import json
from pathlib import Path

from server.stores import catalog_store, session_store

ALLOWED_CLASS_YEARS = ("First-year", "Sophomore")
ALLOWED_STATUSES = ("declared", "intended")
DEFAULT_STATUS = "declared"
ALLOWED_COURSE_STATUSES = ("completed", "current")

_ROOT = Path(__file__).resolve().parents[2]
_PROGRAMS_PATH = _ROOT / "data" / "programs" / "programs.json"
_SUBJECTS_PATH = _ROOT / "data" / "catalog" / "subjects.json"


def _load_json(path):
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def _program_names(program_type):
    """Names of every data/programs/programs.json entry with this `type`."""
    return [entry["name"] for entry in _load_json(_PROGRAMS_PATH) if entry["type"] == program_type]


def _subject_names():
    return [entry["name"] for entry in _load_json(_SUBJECTS_PATH)]


def get_catalogs(catalog_db_path):
    """The browsable option lists for the client's catalog-search fields.

    Re-reads both JSON files on every call — negligible given their size
    (90 program rows, 65 subject rows), and not worth the complexity of a
    cache. `courses` is the one list read from the database instead: the
    full non-administrative course catalog, sent to the client once.
    """
    return {
        "interests": _subject_names(),
        "majors": _program_names("major"),
        "minors": _program_names("minor"),
        "courses": catalog_store.list_courses(catalog_db_path),
    }


def _validate_selections(selections, allowed_names, kind):
    for entry in selections:
        program = entry.get("program")
        status = entry.get("status", DEFAULT_STATUS)
        if program not in allowed_names:
            return f"{program!r} is not a recognized {kind}."
        if status not in ALLOWED_STATUSES:
            return f"Status must be 'declared' or 'intended', not {status!r}."
    return None


def _validate_courses(courses, catalog_db_path):
    if courses and not catalog_db_path:
        return "Course catalog is unavailable; cannot validate courses."
    seen = set()
    for entry in courses:
        status = entry.get("status")
        if status not in ALLOWED_COURSE_STATUSES:
            return f"Course status must be 'completed' or 'current', not {status!r}."
        course_id, code = entry.get("course_id"), entry.get("code")
        key = (course_id, code)
        if key in seen:
            return f"{code!r} was submitted more than once."
        seen.add(key)
        if not catalog_store.course_row(course_id, code, catalog_db_path):
            return f"{code!r} is not a recognized course."
    return None


def update_profile(db_path, token, *, class_year, now, name=None, interests=None, majors=None, minors=None,
                    courses=None, catalog_db_path=None):
    """Validate and save one intake submission — the one function every
    intake-saving entry point calls (AD-4).

    `name` is optional free-typed text, unvalidated beyond trimming
    whitespace (an empty/whitespace-only value is stored as `None`, never
    an empty string) — collected once at intake, with no dedicated edit
    path of its own; a later edit to any other field via the My Profile
    panel re-saves whatever `name` that save call happens to carry.

    `majors`/`minors` are each a list of `{"program": str, "status": str}`
    pairs; a missing/omitted `status` defaults to `'declared'`. Interests are
    unrestricted (a catalog name or a free-typed custom entry). `courses` is
    a list of `{"course_id": str, "code": str, "status": str}` entries,
    `status` one of `'completed'`/`'current'`; each is re-validated against
    the real catalog via `catalog_store.py` through `catalog_db_path`
    (`request.app.state.database_path` at the route), regardless of what
    client-side validation already checked — `catalog_db_path` only needs to
    be supplied when `courses` is non-empty.

    Returns `{"status": "ok", "profile": {...}}` or
    `{"status": "error", "message": str, "reason": str}` — never raises past
    this boundary, even for an out-of-range class year, an unrecognized
    program code, or a course not present in the catalog. `reason` is
    `"session_not_found"` for a missing/unknown token (the route maps that to
    410, matching `require_session`'s own convention) and `"invalid"` for a
    payload-validation error (422).
    """
    name = (name or "").strip() or None
    interests = list(interests or [])
    majors = [{"program": m.get("program"), "status": m.get("status") or DEFAULT_STATUS} for m in (majors or [])]
    minors = [{"program": m.get("program"), "status": m.get("status") or DEFAULT_STATUS} for m in (minors or [])]
    courses = [{"course_id": c.get("course_id"), "code": c.get("code"), "status": c.get("status")}
               for c in (courses or [])]

    if class_year not in ALLOWED_CLASS_YEARS:
        return {
            "status": "error",
            "reason": "invalid",
            "message": f"Class year must be one of {', '.join(ALLOWED_CLASS_YEARS)}.",
        }

    major_error = _validate_selections(majors, _program_names("major"), "major")
    if major_error:
        return {"status": "error", "reason": "invalid", "message": major_error}

    minor_error = _validate_selections(minors, _program_names("minor"), "minor")
    if minor_error:
        return {"status": "error", "reason": "invalid", "message": minor_error}

    course_error = _validate_courses(courses, catalog_db_path)
    if course_error:
        return {"status": "error", "reason": "invalid", "message": course_error}

    profile = session_store.save_profile(
        db_path, token,
        class_year=class_year, interests=interests, majors=majors, minors=minors, courses=courses, now=now,
        name=name,
    )
    if profile is None:
        return {"status": "error", "reason": "session_not_found", "message": "Session not found."}
    return {"status": "ok", "profile": profile}


def get_profile(db_path, token):
    """Read-side for resume-on-refresh.

    Returns `{"status": "ok", "profile": {...} | None}` — `None` means the
    session is live but has never saved a profile — or
    `{"status": "error", "reason": "session_not_found", "message": str}` if
    `token` matches no session at all (the route maps this to 410, matching
    `require_session`'s own convention for session problems).
    """
    if session_store.get_by_token(db_path, token) is None:
        return {"status": "error", "reason": "session_not_found", "message": "Session not found."}
    return {"status": "ok", "profile": session_store.get_profile_by_token(db_path, token)}
