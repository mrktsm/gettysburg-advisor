"""Intake-profile validation and the single `update_profile` mutation path.

Every intake-saving entry point calls `update_profile` (AD-4) — structured so
Story 1.3 only adds courses onto this same path, never replaces it. Program
and subject catalogs are read directly from their JSON files (there is no
cross-database read pattern in this codebase to invent one for), never
through a database connection.
"""
import json
from pathlib import Path

from server.stores import session_store

ALLOWED_CLASS_YEARS = ("First-year", "Sophomore")
ALLOWED_STATUSES = ("declared", "intended")
DEFAULT_STATUS = "intended"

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


def get_catalogs():
    """The browsable option lists for the client's catalog-search fields.

    Re-reads both JSON files on every call — negligible given their size
    (90 program rows, 65 subject rows), and not worth the complexity of a
    cache.
    """
    return {
        "interests": _subject_names(),
        "majors": _program_names("major"),
        "minors": _program_names("minor"),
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


def update_profile(db_path, token, *, class_year, now, interests=None, majors=None, minors=None):
    """Validate and save one intake submission — the one function every
    intake-saving entry point calls (AD-4).

    `majors`/`minors` are each a list of `{"program": str, "status": str}`
    pairs; a missing/omitted `status` defaults to `'intended'`. Interests are
    unrestricted (a catalog name or a free-typed custom entry).

    Returns `{"status": "ok", "profile": {...}}` or
    `{"status": "error", "message": str, "reason": str}` — never raises past
    this boundary, even for an out-of-range class year or an unrecognized
    program code. `reason` is `"session_not_found"` for a missing/unknown
    token (the route maps that to 410, matching `require_session`'s own
    convention) and `"invalid"` for a payload-validation error (422).
    """
    interests = list(interests or [])
    majors = [{"program": m.get("program"), "status": m.get("status") or DEFAULT_STATUS} for m in (majors or [])]
    minors = [{"program": m.get("program"), "status": m.get("status") or DEFAULT_STATUS} for m in (minors or [])]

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

    profile = session_store.save_profile(
        db_path, token,
        class_year=class_year, interests=interests, majors=majors, minors=minors, now=now,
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
