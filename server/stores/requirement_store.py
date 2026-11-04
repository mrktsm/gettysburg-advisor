"""Read access to requirements.db (AD-1), plus narrow helpers that resolve
an `attribute`/`subject` requirement_lines row against real course codes in
course_advising.db.

The sole module that reads requirements.db's `requirement_lines`/`programs`
tables -- server/services/degree_progress.py is its only caller. Resolving
an attribute/subject line needs a second, separate connection to
course_advising.db (never an in-SQL ATTACH); those helpers stay in this
module rather than a new one since it's still catalog-reading, same
stores/ layer as catalog_store.py.

Every course identity this story deals with -- in requirement_lines'
`satisfying_courses`, in these resolvers' return values, and in
degree_progress.py's completed/in-progress course lists -- is a plain
course code string (e.g. 'CS 101'), not a (course_id, code) pair. A code
isn't globally unique in course_advising.db (see its schema.sql), but for
degree-progress purposes a student's own record already names one specific
course by its code, and that's the unit this checklist reasons about.
"""
import json

from server.db import connect_readonly


def list_requirement_lines(program_id, db_path):
    """Every requirement_lines row for one program, ordered by `id`
    ascending -- the fixed processing order
    services/degree_progress.py's within-program dedupe depends on.

    `satisfying_courses`/`satisfying_subjects` are each parsed back from
    their JSON-array storage into a Python list (None when the row doesn't
    use that resolution_kind); every other column is passed through as a
    plain dict.
    """
    connection = connect_readonly(db_path)
    try:
        rows = connection.execute(
            "SELECT * FROM requirement_lines WHERE program_id = ? ORDER BY id",
            (program_id,),
        ).fetchall()
        lines = []
        for row in rows:
            line = dict(row)
            if line["satisfying_courses"] is not None:
                line["satisfying_courses"] = json.loads(line["satisfying_courses"])
            if line["satisfying_subjects"] is not None:
                line["satisfying_subjects"] = json.loads(line["satisfying_subjects"])
            lines.append(line)
        return lines
    finally:
        connection.close()


def resolve_attribute_courses(attribute, value, catalog_db_path):
    """Every distinct course code carrying this (attribute, value) tag in
    course_advising.db's course_attributes table, e.g. ('GBC', 'GHUM') ->
    every Humanities-tagged course code. Sorted for determinism.

    Excludes administrative (placeholder, non-real-class) listings, same
    as every other catalog-reading query in this codebase (catalog_store.py,
    course_search.py) -- course_attributes has no administrative column of
    its own, so this joins back to courses to filter on it.
    """
    connection = connect_readonly(catalog_db_path)
    try:
        rows = connection.execute(
            "SELECT DISTINCT ca.code FROM course_attributes ca "
            "JOIN courses c ON c.course_id = ca.course_id AND c.code = ca.code "
            "WHERE ca.attribute = ? AND ca.value = ? AND c.administrative = 0 "
            "ORDER BY ca.code",
            (attribute, value),
        ).fetchall()
        return [row["code"] for row in rows]
    finally:
        connection.close()


def resolve_subject_courses(subject, catalog_db_path):
    """Every distinct course code under this exact subject code in
    course_advising.db's courses table, e.g. 'FYS' -> every First-Year
    Seminar course code (not 'FYS-W'/'FYS-DS', which are distinct subject
    codes). Sorted for determinism.

    Excludes administrative (placeholder, non-real-class) listings, same
    as every other catalog-reading query in this codebase.
    """
    connection = connect_readonly(catalog_db_path)
    try:
        rows = connection.execute(
            "SELECT DISTINCT code FROM courses WHERE subject = ? AND administrative = 0 "
            "ORDER BY code",
            (subject,),
        ).fetchall()
        return [row["code"] for row in rows]
    finally:
        connection.close()


def resolve_subject_range_courses(subject, min_number, max_number, catalog_db_path):
    """Every distinct course code under this exact subject code in
    course_advising.db's courses table whose catalog number falls within
    the inclusive [min_number, max_number] range, e.g. ('ENG', 210, 289)
    -> every 200-level English literature course code. Sorted for
    determinism.

    `catalog_number` is a plain TEXT column that can carry a non-numeric
    suffix (e.g. '211-BH', '127BA') -- `CAST(... AS INTEGER)` reads only
    the leading digit run (0 if there is none), which is exactly the
    numeric part this range check needs; no Python-side string parsing.

    Excludes administrative (placeholder, non-real-class) listings, same
    as every other catalog-reading query in this codebase.
    """
    connection = connect_readonly(catalog_db_path)
    try:
        rows = connection.execute(
            "SELECT DISTINCT code FROM courses WHERE subject = ? AND administrative = 0 "
            "AND CAST(catalog_number AS INTEGER) BETWEEN ? AND ? "
            "ORDER BY code",
            (subject, min_number, max_number),
        ).fetchall()
        return [row["code"] for row in rows]
    finally:
        connection.close()


def resolve_same_subject_courses(subjects, catalog_db_path):
    """Every distinct course code under any of these exact subject codes
    in course_advising.db's courses table, e.g. `["JPN", "SPAN", ...]` ->
    every real course code in any of those departments. Sorted for
    determinism.

    Returns the flat union pool only -- "`min_count` matches must come
    from the *same one* of these subjects" (spec-4-8, e.g. "2 courses in
    sequence in the same language") is an evaluation-time constraint, not
    a resolution-time one, since which subject "wins" depends on the
    student's own completed/in-progress courses; see
    `server/rules/degree_progress.py:evaluate_requirement_line`'s
    `same_subject` branch.

    Excludes administrative (placeholder, non-real-class) listings, same
    as every other catalog-reading query in this codebase.
    """
    connection = connect_readonly(catalog_db_path)
    try:
        placeholders = ", ".join("?" for _ in subjects)
        rows = connection.execute(
            f"SELECT DISTINCT code FROM courses WHERE subject IN ({placeholders}) AND administrative = 0 "
            "ORDER BY code",
            tuple(subjects),
        ).fetchall()
        return [row["code"] for row in rows]
    finally:
        connection.close()
