"""Intake-profile validation and the single `update_profile` mutation path.

Every intake-saving entry point calls `update_profile` (AD-4) — structured so
Story 1.3 only adds courses onto this same path, never replaces it. Program
and subject catalogs are read directly from their JSON files, never through a
database connection — courses are the exception: Story 1.3 validates each
selected course against the real course catalog via `catalog_store.py`, the
first intake field checked against a database instead of a JSON file.
"""
import json
import re
from pathlib import Path

from server.stores import catalog_store, session_store

ALLOWED_CLASS_YEARS = ("Incoming Student", "First-year", "Sophomore")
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


def _words(value):
    return re.findall(r"[a-z0-9]+", value.casefold())


def get_program_matches(query):
    """Resolve a major or minor name, however the student said it, to its
    exact catalog entries — for the `update_profile` chat tool's
    `lookup_program` companion (`server/llm/tools.py`), which must never
    invent or guess a catalog spelling before saving one. Mirrors
    `term_lookup.get_term_matches`'s contract: an exact (case-insensitive)
    name match short-circuits; otherwise every program whose name contains
    all of `query`'s words matches. `status` is `'ok'` for exactly one
    match, `'ambiguous'` for more than one (e.g. "Computer Science"
    matching both the BA and BS track — the caller should ask the student
    which), or `'no_matches'`. Invalid input raises `ValueError`.
    """
    if not isinstance(query, str) or not query.strip():
        raise ValueError("query must be a non-empty major or minor name")
    words = _words(query)
    if not words:
        raise ValueError("query must be a non-empty major or minor name")
    programs = _load_json(_PROGRAMS_PATH)
    trimmed = query.strip().casefold()
    matches = [entry for entry in programs if entry["name"].casefold() == trimmed]
    if not matches:
        matches = [entry for entry in programs if all(word in _words(entry["name"]) for word in words)]
    return {
        "status": "ok" if len(matches) == 1 else "ambiguous" if matches else "no_matches",
        "query": query.strip(),
        "matches": [{"program": entry["name"], "type": entry["type"]} for entry in matches],
    }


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


def apply_profile_update(db_path, token, *, catalog_db_path, now, class_year=None,
                          majors=None, minors=None, interests=None, courses=None):
    """Merges an AI-driven partial update — new majors/minors/interests/courses
    the student mentioned mid-conversation, or their class year — onto the
    student's current saved profile (the `update_profile` chat tool,
    `server/llm/tools.py`), then saves the result through the same
    `update_profile` validation path above (AD-4) — nothing here bypasses it.

    Works the same whether or not a profile already exists: with one, only
    what's given changes (an omitted field keeps its current saved value,
    majors/minors/interests are added onto what's already saved, deduped by
    name, never replacing or removing an existing entry, and a course
    already on the profile has its status updated in place — e.g.
    `current` -> `completed` — while a new one is appended); without one,
    this call creates the first profile from whatever the student has told
    the assistant so far, same as if they'd filled out the intake board.

    `class_year` is the one field intake itself always requires, so it's
    the one case this can't paper over: without an existing profile to fall
    back on, a call with no `class_year` returns
    `{"status": "error", "reason": "class_year_required", ...}` — the
    caller should ask the student for it before calling this again, not
    retry blindly.
    """
    current = get_profile(db_path, token)
    if current["status"] != "ok":
        return current
    profile = current["profile"]

    resolved_class_year = class_year or (profile["class_year"] if profile else None)
    if not resolved_class_year:
        return {
            "status": "error", "reason": "class_year_required",
            "message": "A class year is needed before anything else can be saved — ask the student for it.",
        }

    merged_majors = list(profile["majors"]) if profile else []
    for update in (majors or []):
        if not any(existing["program"] == update["program"] for existing in merged_majors):
            merged_majors.append({"program": update["program"], "status": update.get("status") or DEFAULT_STATUS})

    merged_minors = list(profile["minors"]) if profile else []
    for update in (minors or []):
        if not any(existing["program"] == update["program"] for existing in merged_minors):
            merged_minors.append({"program": update["program"], "status": update.get("status") or DEFAULT_STATUS})

    merged_interests = list(profile["interests"]) if profile else []
    for interest in (interests or []):
        if interest not in merged_interests:
            merged_interests.append(interest)

    merged_courses = [dict(entry) for entry in profile["courses"]] if profile else []
    for update in (courses or []):
        key = (update.get("course_id"), update.get("code"))
        existing = next((entry for entry in merged_courses if (entry["course_id"], entry["code"]) == key), None)
        if existing:
            existing["status"] = update["status"]
        else:
            merged_courses.append({"course_id": update["course_id"], "code": update["code"], "status": update["status"]})

    return update_profile(
        db_path, token,
        class_year=resolved_class_year,
        name=profile.get("name") if profile else None,
        interests=merged_interests,
        majors=merged_majors,
        minors=merged_minors,
        courses=merged_courses,
        catalog_db_path=catalog_db_path,
        now=now,
    )
