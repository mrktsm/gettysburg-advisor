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
from server.services import program_catalog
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
    """Read-side entry point for Story 3.2's `GET /degree-progress/{program_id}`
    — in practice, only ever called with `program_id="curriculum"` (the
    Gettysburg Curriculum panel and the plan PDF); the Major/Minor Progress
    panels resolve their own program_id(s) server-side via the declared-
    program functions below instead.

    Looks up the session's saved profile via
    `server/stores/session_store.py: get_profile_by_token` (unchanged --
    already returns `courses: [{course_id, code, status}]`), splits its
    `courses` into `completed_courses`/`in_progress_courses` code lists by
    `status`, and calls `compute_program_progress` unchanged. A session with
    no saved profile at all (or one saved with nothing filled in) is simply
    zero completed/in-progress courses, not a special case -- the Gettysburg
    Curriculum applies to every student regardless of profile completeness,
    so its checklist (everything "not met") still has real content to show.

    Returns a status envelope:
      - `{"status": "ok", "lines": [...]}` -- always, once the session
        itself checks out.
      - `{"status": "error", "reason": "session_not_found"}` if `token`
        matches no session at all (the route maps this to 410, matching
        `require_session`'s own convention for session problems).
    """
    if session_store.get_by_token(user_db_path, token) is None:
        return {"status": "error", "reason": "session_not_found"}

    profile = session_store.get_profile_by_token(user_db_path, token)
    completed_courses = [c["code"] for c in profile["courses"] if c["status"] == "completed"] if profile else []
    in_progress_courses = [c["code"] for c in profile["courses"] if c["status"] == "current"] if profile else []

    lines = compute_program_progress(
        program_id, completed_courses, in_progress_courses, requirements_db_path, catalog_db_path,
    )
    return {"status": "ok", "lines": lines}


def _get_declared_program_progress_for_session(
    selections_key, resolver, token, user_db_path, requirements_db_path, catalog_db_path,
    programs_path, catalog_links_path,
):
    """Shared read-side logic behind `get_major_progress_for_session` and
    `get_minor_progress_for_session` (spec-4-4, spec-4-5, spec-4-7) --
    identical in every way except which profile field (`selections_key`,
    `"majors"` or `"minors"`) and which `program_catalog` resolver function
    is used.

    Same session/profile checks as `get_progress_for_session`, then resolves
    *every* one of the session's saved profile's selections via `resolver`
    (spec-4-7 -- a student can double/triple major or minor, so this no
    longer picks a single winner) before ever touching
    `compute_program_progress` -- this is entirely about *which*
    program_id(s) to call that unchanged function with, never about how
    progress itself is computed.

    Returns a status envelope:
      - `{"status": "error", "reason": "session_not_found"}` if `token`
        matches no session at all (the route maps this to 410, same as
        `get_progress_for_session`).
      - `{"status": "no_profile", "lines": []}` if the session is live but
        has no saved profile yet -- defensive only, mirroring
        `get_progress_for_session`'s own convention.
      - `{"status": "not_applicable", "programs": []}` if the profile's
        selection list is empty (undecided).
      - `{"status": "ok", "programs": [...]}` otherwise -- one entry per
        selection, in the profile's own list order, each
        `{"program": str, "program_status": str, "available": bool,
        "program_id": str | None, "title": str, "lines": [...]}`.
        `available` is `False` (and `lines` is `[]`) for a selection with no
        authored `requirement_seeds.json` checklist yet (FR-8a) -- that
        selection still gets its own entry/tab, never hidden.
    """
    if session_store.get_by_token(user_db_path, token) is None:
        return {"status": "error", "reason": "session_not_found"}

    profile = session_store.get_profile_by_token(user_db_path, token)
    if profile is None:
        return {"status": "no_profile", "lines": []}

    resolve_kwargs = {}
    if programs_path is not None:
        resolve_kwargs["programs_path"] = programs_path
    if catalog_links_path is not None:
        resolve_kwargs["catalog_links_path"] = catalog_links_path
    resolved_programs = resolver(profile[selections_key], **resolve_kwargs)
    if not resolved_programs:
        return {"status": "not_applicable", "programs": []}

    completed_courses = [course["code"] for course in profile["courses"] if course["status"] == "completed"]
    in_progress_courses = [course["code"] for course in profile["courses"] if course["status"] == "current"]

    programs = []
    for resolved in resolved_programs:
        available = resolved["program_id"] is not None
        lines = (
            compute_program_progress(
                resolved["program_id"], completed_courses, in_progress_courses,
                requirements_db_path, catalog_db_path,
            )
            if available else []
        )
        programs.append({
            "program": resolved["program"],
            "program_status": resolved["program_status"],
            "available": available,
            "program_id": resolved["program_id"],
            "title": resolved["title"],
            "lines": lines,
        })

    return {"status": "ok", "programs": programs}


def get_major_progress_for_session(
    token, user_db_path, requirements_db_path, catalog_db_path,
    programs_path=None, catalog_links_path=None,
):
    """Read-side entry point for spec-4-4's `GET /degree-progress/major`.
    See `_get_declared_program_progress_for_session` for the full contract.
    """
    return _get_declared_program_progress_for_session(
        "majors", program_catalog.resolve_major_program,
        token, user_db_path, requirements_db_path, catalog_db_path, programs_path, catalog_links_path,
    )


def get_minor_progress_for_session(
    token, user_db_path, requirements_db_path, catalog_db_path,
    programs_path=None, catalog_links_path=None,
):
    """Read-side entry point for spec-4-5's `GET /degree-progress/minor`.
    See `_get_declared_program_progress_for_session` for the full contract.
    """
    return _get_declared_program_progress_for_session(
        "minors", program_catalog.resolve_minor_program,
        token, user_db_path, requirements_db_path, catalog_db_path, programs_path, catalog_links_path,
    )


def _flatten_slot(slot):
    return [slot] if isinstance(slot, str) else list(slot)


def _remaining_codes_for_line(line, resolved_codes, completed_courses, in_progress_courses):
    """This line's eligible pool, minus whatever the profile has already
    completed or is currently taking (either one already covers the
    course; it doesn't need to be suggested again) -- the candidates
    `missing_requirements_for_profile` offers as `example_courses`.

    For `resolution_kind == "courses"`, `resolved_codes` is a slot list the
    same way `evaluate_requirement_line`/`_evaluate_core_slots` reads it --
    each slot is one specific code or a group of interchangeable
    alternatives (e.g. `["BIO 212", "BIO 213"]` meaning either one fills
    this slot). A slot is excluded as a *whole slot* the moment any one of
    its alternatives is taken -- the other alternative(s) never appear as
    still-needed, the same way a satisfied "BIO 212 or BIO 213" slot never
    shows its unused half as missing on the degree-progress panel. Checking
    satisfaction per slot before flattening is what `_flatten_slot`-then-
    subtract (the previous approach here) got wrong: it flattened every
    alternative into one pool first, so an untaken alternative of an
    already-satisfied slot looked exactly like a genuinely missing course.
    An elective (pick-N-of-M, no grouping) line is unaffected either way --
    every one of its "slots" is already just a single code.
    """
    taken = set(completed_courses) | set(in_progress_courses)
    if line["resolution_kind"] != "courses":
        return [code for code in resolved_codes if code not in taken]
    remaining = []
    for slot in resolved_codes:
        codes = _flatten_slot(slot)
        if any(code in taken for code in codes):
            continue
        remaining.extend(codes)
    return remaining


# Caps keeping `missing_requirements_for_profile`'s note a short, readable
# prompt addition rather than dumping an entire checklist every turn.
MAX_REQUIREMENT_LINES = 8
MAX_EXAMPLE_COURSES = 6


def _missing_items(program_id, completed_courses, in_progress_courses, requirements_db_path, catalog_db_path):
    """Every not-"met" requirement_lines row for one program, as a compact
    `{requirement_name, status, remaining, example_courses}` dict --
    `prompt.py: profile_note`'s raw material for prioritizing course
    suggestions toward what's actually still missing. Reuses the exact
    resolution/evaluation `compute_program_progress` does (never a second,
    looser notion of "missing"), just filtered to what isn't "met" yet and
    capped for prompt size.
    """
    lines = requirement_store.list_requirement_lines(program_id, requirements_db_path)
    available_completed, available_in_progress = list(completed_courses), list(in_progress_courses)
    items = []
    for line in lines:
        resolved = _resolve_satisfying_codes(line, catalog_db_path)
        result = evaluate_requirement_line(line, resolved, available_completed, available_in_progress)
        claimed = set(result["satisfying_courses"])
        if claimed:
            available_completed = [c for c in available_completed if c not in claimed]
            available_in_progress = [c for c in available_in_progress if c not in claimed]
        if result["status"] == "met":
            continue
        items.append({
            "requirement_name": line["requirement_name"],
            "status": result["status"],
            "remaining": max(result["min_count"] - len(result["satisfying_courses"]), 0),
            "example_courses": _remaining_codes_for_line(
                line, resolved, completed_courses, in_progress_courses,
            )[:MAX_EXAMPLE_COURSES],
        })
        if len(items) >= MAX_REQUIREMENT_LINES:
            break
    return items


def missing_requirements_for_profile(profile, *, requirements_db_path, catalog_db_path,
                                      programs_path=None, catalog_links_path=None):
    """What `profile` still needs for the Gettysburg Curriculum and any
    declared/intended major(s)/minor(s) — for `prompt.py: profile_note`, so
    show_courses can prioritize a course that actually moves the student
    toward graduation over an arbitrary elective. Takes the already-loaded
    profile dict directly (no token/session lookup here — the caller
    already has one), and computes degree progress the same way
    `get_progress_for_session`/`get_major_progress_for_session` do, so chat
    suggestions and the panels the student can open never disagree.

    Returns `{"curriculum": [...], "majors": [{"program": str, "items":
    [...]}], "minors": [...]}` — a selection with no authored checklist yet
    (`program_id` doesn't resolve) is silently omitted, matching the
    panels' own "not available" handling; there's nothing to prioritize
    toward for it. `None` if `profile` is `None` (nothing saved yet).
    """
    if profile is None:
        return None

    completed = [c["code"] for c in profile["courses"] if c["status"] == "completed"]
    in_progress = [c["code"] for c in profile["courses"] if c["status"] == "current"]

    resolve_kwargs = {}
    if programs_path is not None:
        resolve_kwargs["programs_path"] = programs_path
    if catalog_links_path is not None:
        resolve_kwargs["catalog_links_path"] = catalog_links_path

    def _program_sections(selections, resolver):
        sections = []
        for resolved in resolver(selections, **resolve_kwargs):
            if resolved["program_id"] is None:
                continue
            items = _missing_items(resolved["program_id"], completed, in_progress, requirements_db_path, catalog_db_path)
            if items:
                sections.append({"program": resolved["program"], "items": items})
        return sections

    return {
        "curriculum": _missing_items("curriculum", completed, in_progress, requirements_db_path, catalog_db_path),
        "majors": _program_sections(profile["majors"], program_catalog.resolve_major_program),
        "minors": _program_sections(profile["minors"], program_catalog.resolve_minor_program),
    }


def _resolve_satisfying_codes(line, catalog_db_path):
    """Resolve one requirement_lines row's real satisfying-course codes,
    dispatching on `resolution_kind` -- the one place this story's five
    resolution mechanisms are chosen between.
    """
    kind = line["resolution_kind"]
    if kind == "courses":
        # May contain slot groups (spec-4-9, e.g. `["CS 201", "MATH 215"]`
        # meaning "CS 201 or MATH 215" fills one slot) as well as plain
        # code strings -- `evaluate_requirement_line` is the one place
        # that structure is interpreted; this function just passes it
        # through unchanged, same as every other kind's resolver.
        return list(line["satisfying_courses"])
    if kind == "attribute":
        return requirement_store.resolve_attribute_courses(
            line["satisfying_attribute"], line["satisfying_value"], catalog_db_path,
        )
    if kind == "subject":
        return requirement_store.resolve_subject_courses(line["satisfying_subject"], catalog_db_path)
    if kind == "subject_range":
        return requirement_store.resolve_subject_range_courses(
            line["satisfying_subject"], line["satisfying_min_number"], line["satisfying_max_number"],
            catalog_db_path,
        )
    if kind == "same_subject":
        return requirement_store.resolve_same_subject_courses(line["satisfying_subjects"], catalog_db_path)
    raise ValueError(f"Unknown resolution_kind: {kind!r}")
