"""Pure per-line degree-progress evaluation (AD-8).

`evaluate_requirement_line` never queries anything -- the caller
(server/services/degree_progress.py, via server/stores/requirement_store.py)
resolves which course codes count for a line before calling it, so this
stays synthetic-profile-testable: a test can hand it plain lists of course
codes without touching either database.
"""

from collections import defaultdict


def evaluate_requirement_line(line, resolved_satisfying_codes, completed_courses, in_progress_courses):
    """Decide one requirement_lines row's status given the real course
    codes that satisfy it (`resolved_satisfying_codes`, already resolved
    by the caller via requirement_store.py) and the student's own
    completed/in-progress course codes.

    For `resolution_kind == "courses"`, `resolved_satisfying_codes` is the
    line's own raw slot list, passed through unchanged by
    `requirement_store.py`'s resolver -- each item is either one specific
    course code (`str`) or a group of interchangeable alternatives
    (`list[str]`, spec-4-9) -- never flattened ahead of time, since
    whether `min_count` equals the *slot* count (every slot mandatory,
    "core") rather than the flattened code count determines which
    evaluation path below applies. Every other `resolution_kind` never
    groups, so `resolved_satisfying_codes` is always a flat list of plain
    code strings for them.

    Status:
      - "met" if at least `line["min_count"]` of `completed_courses` match
        the eligible pool.
      - "in_progress" if completed alone isn't enough, but completed +
        in_progress together reach `min_count`.
      - "not_met" otherwise.

    `satisfying_courses` in the result names the matching course codes
    actually counted -- completed ones first, then as many in-progress
    ones as needed to reach `min_count` -- capped at `min_count` total.
    A match beyond what's needed (e.g. two completed Humanities-tagged
    courses when only one is required) is *not* included, so the caller's
    within-program dedupe only removes a course from the available pool
    when it was actually needed to satisfy this line, leaving genuine
    surplus matches available for a later line.

    `term` is always None in this story -- `profile_courses` (Epic 1)
    has no term column for a course marked `current`, so there's no data
    to resolve a term from yet (see this story's spec Boundaries and the
    deferred-work.md entry it logs).

    `completed_courses`/`in_progress_courses` are deduped to unique codes
    (first occurrence kept) before matching, and a code counted as
    completed is excluded from in-progress matches too -- `profile_courses`'
    own schema allows two different `course_id` rows to share one bare
    `code` for the same profile (even across different statuses), and that
    must not let a single real course count twice toward `min_count`.
    """
    min_count = line["min_count"]
    resolution_kind = line["resolution_kind"]
    unique_completed = list(dict.fromkeys(completed_courses))
    unique_in_progress = list(dict.fromkeys(in_progress_courses))

    if resolution_kind == "courses" and min_count == len(resolved_satisfying_codes):
        # Core (spec-4-9): every one of this line's slots is individually
        # mandatory -- `resolved_satisfying_codes` is this line's own raw
        # slot list (requirement_store.py's 'courses' resolver passes it
        # through unchanged), where a slot is either one specific course
        # code (`str`) or a group of interchangeable alternatives
        # (`list[str]`, e.g. `["CS 201", "MATH 215"]` meaning "CS 201 or
        # MATH 215" fills this one slot, never both). min_count equals the
        # slot count here, e.g. "DS 256 AND DS 325" (2 plain slots,
        # min_count=2) or CS major's 8-course core line where one of the
        # 8 is really an either/or pair (7 slots, min_count=7).
        status, satisfying_courses, all_courses = _evaluate_core_slots(
            resolved_satisfying_codes, unique_completed, unique_in_progress,
        )
    else:
        # Elective: a 'courses'-kind line whose min_count is LESS than its
        # slot count is really a pick-N-of-M list -- a large elective bank
        # (e.g. "3 of these 37 courses") with no grouping at all (every
        # other resolution_kind never groups either). Flatten defensively
        # before building `eligible` -- a plain `set(...)` would raise on
        # an unhashable nested list if a 'courses' line ever did mix
        # grouping into a pick-N-of-M shape, which authoring shouldn't do,
        # but this path must still never crash if it ever happened.
        flat_codes = [
            code
            for item in resolved_satisfying_codes
            for code in ([item] if isinstance(item, str) else item)
        ]
        eligible = set(flat_codes)
        completed_matches = [code for code in unique_completed if code in eligible]
        # A code already counted as completed is never also counted as
        # in-progress -- profile_courses can have two different course_id
        # rows share one bare code, one 'completed' and one 'current';
        # that single real course should count once, as completed (the
        # stronger status).
        completed_set = set(completed_matches)
        in_progress_matches = [
            code for code in unique_in_progress if code in eligible and code not in completed_set
        ]

        all_courses = None
        if resolution_kind == "same_subject":
            # "N courses from the SAME ONE subject, out of several eligible
            # subjects" (spec-4-8, e.g. "2 courses in sequence in the same
            # language") -- the generic count-everything-in-`eligible`
            # logic below would wrongly let, say, one Spanish course plus
            # one French course add up; here, matches are grouped by
            # subject (the code's own first space-separated token -- safe,
            # since no subject code in course_advising.db's subjects table
            # contains a space) and `min_count` must be reached within one
            # single subject.
            status, satisfying_courses = _evaluate_same_subject(
                completed_matches, in_progress_matches, min_count,
            )
        else:
            if len(completed_matches) >= min_count:
                status = "met"
            elif len(completed_matches) + len(in_progress_matches) >= min_count:
                status = "in_progress"
            else:
                status = "not_met"
            satisfying_courses = (completed_matches + in_progress_matches)[:min_count]

    return {
        "requirement_line_id": line["id"],
        "requirement_name": line["requirement_name"],
        "status": status,
        "satisfying_courses": satisfying_courses,
        "min_count": min_count,
        "term": None,
        "resolution_kind": resolution_kind,
        "all_courses": all_courses,
    }


def _subject_of(code):
    """A course code's subject prefix, e.g. 'JPN 301' -> 'JPN'. Safe to
    derive by string-splitting (no DB lookup needed, keeping this module
    DB-free per AD-8) because no subject code in course_advising.db's own
    subjects table contains a space."""
    return code.split(" ", 1)[0]


def _evaluate_same_subject(completed_matches, in_progress_matches, min_count):
    """The `same_subject` resolution_kind's status/satisfying_courses
    (spec-4-8): `min_count` matches must come from one single subject
    among however many the line's pool spans, not summed across subjects.

    Picks one "winning" subject deterministically:
      - "met": the alphabetically-first subject whose completed matches
        alone reach `min_count`.
      - else "in_progress": the alphabetically-first subject whose
        completed+in-progress matches together reach `min_count`.
      - else "not_met": the subject with the most total matches (ties
        broken alphabetically) -- still reports its partial progress
        rather than an empty list, consistent with every other kind's
        "not met yet, but here's what's counted so far" behavior.
      - no matches at all: "not_met", an empty list.

    `satisfying_courses` is that one winning subject's own matches only
    (completed first, then in-progress), capped at `min_count` -- never a
    blend of two different subjects.
    """
    by_subject = defaultdict(lambda: {"completed": [], "in_progress": []})
    for code in completed_matches:
        by_subject[_subject_of(code)]["completed"].append(code)
    for code in in_progress_matches:
        by_subject[_subject_of(code)]["in_progress"].append(code)

    if not by_subject:
        return "not_met", []

    subjects = sorted(by_subject)

    def completed_count(subject):
        return len(by_subject[subject]["completed"])

    def total_count(subject):
        return completed_count(subject) + len(by_subject[subject]["in_progress"])

    met_subjects = [s for s in subjects if completed_count(s) >= min_count]
    if met_subjects:
        winner = met_subjects[0]
        status = "met"
    else:
        in_progress_subjects = [s for s in subjects if total_count(s) >= min_count]
        if in_progress_subjects:
            winner = in_progress_subjects[0]
            status = "in_progress"
        else:
            winner = max(subjects, key=total_count)
            status = "not_met"

    satisfying_courses = (by_subject[winner]["completed"] + by_subject[winner]["in_progress"])[:min_count]
    return status, satisfying_courses


def _normalize_slot(slot):
    """A core line's slot (spec-4-9) is either one specific course code
    (`str`) or a group of interchangeable alternatives (`list[str]`, e.g.
    `["CS 201", "MATH 215"]` meaning "CS 201 or MATH 215") -- always
    returns the group form so every slot can be handled uniformly."""
    return [slot] if isinstance(slot, str) else list(slot)


def _slot_label(codes):
    """The display label for one slot's `all_courses` entry -- the single
    code itself, every pair joined with "or" (e.g. "CS 201 or MATH 215"),
    or every 3+-way alternative joined with a serial/Oxford comma (e.g.
    "ANTH 300, ANTH 323, or ANTH 324")."""
    if len(codes) == 1:
        return codes[0]
    if len(codes) == 2:
        return f"{codes[0]} or {codes[1]}"
    return ", ".join(codes[:-1]) + f", or {codes[-1]}"


def _evaluate_core_slots(raw_slots, completed_courses, in_progress_courses):
    """Per-slot evaluation for a core line whose slots can include
    alternatives groups (spec-4-9). Every slot must be satisfied for the
    line to be "met" -- a slot with several alternative codes is satisfied
    by completing ANY ONE of them, never requiring more than one (that's
    the whole point of grouping them into one slot rather than listing
    them as two separate mandatory courses).

    `all_courses` names every SLOT (one entry per slot, even a group --
    never one entry per individual code within a group), so a student who
    took CS 201 (not MATH 215) sees one "CS 201 or MATH 215" row marked
    completed, not two conflicting rows.

    `satisfying_courses` is the one specific code that actually satisfied
    each completed/in-progress slot (never both alternatives of the same
    slot, even if a student happens to have completed both, so the unused
    one stays available for `compute_program_progress`'s cross-line
    dedupe) -- completed slots' codes first, then in-progress slots'
    codes, in slot (authored) order.

    `completed_courses`/`in_progress_courses` are expected already deduped
    to unique codes (the caller's `unique_completed`/`unique_in_progress`)
    and already mutually exclusive per `evaluate_requirement_line`'s own
    completed-beats-in-progress rule.
    """
    completed_set = set(completed_courses)
    in_progress_set = set(in_progress_courses) - completed_set

    all_courses = []
    completed_codes = []
    in_progress_codes = []
    met_count = 0
    started_count = 0

    for raw_slot in raw_slots:
        codes = _normalize_slot(raw_slot)
        satisfied_by = next((code for code in codes if code in completed_set), None)
        if satisfied_by is not None:
            status = "completed"
            completed_codes.append(satisfied_by)
            met_count += 1
            started_count += 1
        else:
            satisfied_by = next((code for code in codes if code in in_progress_set), None)
            if satisfied_by is not None:
                status = "in_progress"
                in_progress_codes.append(satisfied_by)
                started_count += 1
            else:
                status = "not_taken"
        all_courses.append({"code": _slot_label(codes), "status": status})

    num_slots = len(raw_slots)
    if met_count >= num_slots:
        line_status = "met"
    elif started_count >= num_slots:
        line_status = "in_progress"
    else:
        line_status = "not_met"

    satisfying_courses = completed_codes + in_progress_codes
    return line_status, satisfying_courses, all_courses
