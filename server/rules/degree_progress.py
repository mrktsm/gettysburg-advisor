"""Pure per-line degree-progress evaluation (AD-8).

`evaluate_requirement_line` never queries anything -- the caller
(server/services/degree_progress.py, via server/stores/requirement_store.py)
resolves which course codes count for a line before calling it, so this
stays synthetic-profile-testable: a test can hand it plain lists of course
codes without touching either database.
"""


def evaluate_requirement_line(line, resolved_satisfying_codes, completed_courses, in_progress_courses):
    """Decide one requirement_lines row's status given the real course
    codes that satisfy it (`resolved_satisfying_codes`, already resolved
    by the caller via requirement_store.py) and the student's own
    completed/in-progress course codes.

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
    eligible = set(resolved_satisfying_codes)
    unique_completed = list(dict.fromkeys(completed_courses))
    unique_in_progress = list(dict.fromkeys(in_progress_courses))
    completed_matches = [code for code in unique_completed if code in eligible]
    # A code already counted as completed is never also counted as
    # in-progress -- profile_courses can have two different course_id rows
    # share one bare code, one 'completed' and one 'current'; that single
    # real course should count once, as completed (the stronger status).
    completed_set = set(completed_matches)
    in_progress_matches = [
        code for code in unique_in_progress if code in eligible and code not in completed_set
    ]

    min_count = line["min_count"]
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
    }
