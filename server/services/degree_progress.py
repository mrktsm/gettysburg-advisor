"""Degree-progress orchestration (AD-4, AD-16).

`compute_program_progress` is the ONE module Story 3.2/3.3 and Epic 4 may
call to compute a program's requirement-line progress -- it loads a
program's lines via server/stores/requirement_store.py, resolves each
line's real satisfying-course codes, evaluates each line with the pure
server/rules/degree_progress.evaluate_requirement_line, and returns the
assembled list. It never persists anything -- a fresh result every call.

`get_progress_for_session` (Story 3.2) is the read-side entry point the
`GET /degree-progress/{program_id}` route calls: it resolves a session's
saved profile into the `completed_courses`/`in_progress_courses` code lists
`compute_program_progress` needs, without changing that function at all.
"""
from server.rules.degree_progress import evaluate_requirement_line
from server.stores import requirement_store, session_store


def compute_program_progress(program_id, completed_courses, in_progress_courses, db_path, catalog_db_path):
    """Return the evaluated requirement_lines for `program_id`, in the same
    fixed order they're stored (`requirement_lines.id` ascending).

    Within-program dedupe (AD-9's scope note, AD-16): lines are processed
    in that fixed order, and once a specific course code has been claimed
    as a satisfying course for one line (i.e. it appears in that line's
    result `satisfying_courses`), it's removed from the pool of available
    completed/in-progress courses before evaluating any later line in this
    same program -- so the same course never counts toward two lines
    within one program/panel. A course that merely matched a line's
    eligible set but wasn't needed to reach `min_count` is left available.

    Cross-panel double-counting (the same course satisfying a Gettysburg
    Curriculum line and a separate major/minor line in Epic 4) is
    unaffected -- that's a different program's pool entirely, computed by
    a separate call to this function.
    """
    lines = requirement_store.list_requirement_lines(program_id, db_path)

    available_completed = list(completed_courses)
    available_in_progress = list(in_progress_courses)

    results = []
    for line in lines:
        resolved_satisfying_codes = _resolve_satisfying_codes(line, catalog_db_path)
        result = evaluate_requirement_line(
            line, resolved_satisfying_codes, available_completed, available_in_progress,
        )
        results.append(result)

        claimed = set(result["satisfying_courses"])
        if claimed:
            available_completed = [c for c in available_completed if c not in claimed]
            available_in_progress = [c for c in available_in_progress if c not in claimed]

    return results


def get_progress_for_session(program_id, token, user_db_path, requirements_db_path, catalog_db_path):
    """Read-side entry point for Story 3.2's `GET /degree-progress/{program_id}`.

    Looks up the session's saved profile via
    `server/stores/session_store.py: get_profile_by_token` (unchanged --
    already returns `courses: [{course_id, code, status}]`), splits its
    `courses` into `completed_courses`/`in_progress_courses` code lists by
    `status`, and calls `compute_program_progress` unchanged.

    Returns a status envelope:
      - `{"status": "ok", "lines": [...]}` on success.
      - `{"status": "error", "reason": "session_not_found"}` if `token`
        matches no session at all (the route maps this to 410, matching
        `require_session`'s own convention for session problems).
      - `{"status": "no_profile", "lines": []}` if the session is live but
        has no saved profile yet -- defensive only, since the client never
        calls this route unless it already knows a profile exists.
    """
    if session_store.get_by_token(user_db_path, token) is None:
        return {"status": "error", "reason": "session_not_found"}

    profile = session_store.get_profile_by_token(user_db_path, token)
    if profile is None:
        return {"status": "no_profile", "lines": []}

    completed_courses = [course["code"] for course in profile["courses"] if course["status"] == "completed"]
    in_progress_courses = [course["code"] for course in profile["courses"] if course["status"] == "current"]

    lines = compute_program_progress(
        program_id, completed_courses, in_progress_courses, requirements_db_path, catalog_db_path,
    )
    return {"status": "ok", "lines": lines}


def _resolve_satisfying_codes(line, catalog_db_path):
    """Resolve one requirement_lines row's real satisfying-course codes,
    dispatching on `resolution_kind` -- the one place this story's three
    resolution mechanisms are chosen between.
    """
    kind = line["resolution_kind"]
    if kind == "courses":
        return list(line["satisfying_courses"])
    if kind == "attribute":
        return requirement_store.resolve_attribute_courses(
            line["satisfying_attribute"], line["satisfying_value"], catalog_db_path,
        )
    if kind == "subject":
        return requirement_store.resolve_subject_courses(line["satisfying_subject"], catalog_db_path)
    raise ValueError(f"Unknown resolution_kind: {kind!r}")
