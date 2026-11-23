"""Row-level access to user_data.db for anonymous sessions and intake profiles.

The sole module that opens user_data.db (AD-1) — server/services/session.py
and server/services/intake.py are its only callers, and every other module
goes through one of those two instead.
"""
from datetime import datetime, timedelta

from server.db import connect_readwrite


def create_session(db_path, token, now):
    """Create a new student + chat_sessions row sharing one unguessable token.

    Returns the new chat_sessions row as a dict.
    """
    connection = connect_readwrite(db_path)
    try:
        connection.execute("BEGIN")
        student_id = connection.execute(
            "INSERT INTO students (external_id, created_at, updated_at) VALUES (NULL, ?, ?)",
            (now, now),
        ).lastrowid
        session_id = connection.execute(
            "INSERT INTO chat_sessions (student_id, token, started_at, last_active_at, status) "
            "VALUES (?, ?, ?, ?, 'active')",
            (student_id, token, now, now),
        ).lastrowid
        row = connection.execute(
            "SELECT * FROM chat_sessions WHERE id = ?", (session_id,)
        ).fetchone()
        connection.commit()
        return dict(row)
    finally:
        connection.close()


def get_by_token(db_path, token):
    """Return the chat_sessions row for a token, or None if there isn't one."""
    connection = connect_readwrite(db_path)
    try:
        row = connection.execute(
            "SELECT * FROM chat_sessions WHERE token = ?", (token,)
        ).fetchone()
        return dict(row) if row else None
    finally:
        connection.close()


def save_profile(db_path, token, class_year, interests, majors, minors, now, courses=None, name=None):
    """Create a new intake_profiles row (+ child rows) for the student behind
    `token`, and point chat_sessions.profile_id at it — the newest row for a
    student is always the current profile, older rows are history.

    `name` is optional free-typed text, collected once at intake -- never
    edited later via the My Profile panel (a fresh value only arrives via a
    brand-new `save_profile` call, same as every other intake field).

    `majors`/`minors` are each a list of `{"program": str, "status": str}`
    dicts, written into profile_majors/profile_minors verbatim. `courses` is
    a list of `{"course_id": str, "code": str, "status": str}` dicts, written
    into profile_courses verbatim — the caller (`services/intake.py`) has
    already validated each one against the catalog.

    Returns the saved profile as `get_profile_by_token` would, or None if
    `token` doesn't match any session (caller's problem to surface, not this
    module's — it never raises past here).
    """
    courses = list(courses or [])
    connection = connect_readwrite(db_path)
    try:
        connection.execute("BEGIN")
        session_row = connection.execute(
            "SELECT id, student_id FROM chat_sessions WHERE token = ?", (token,)
        ).fetchone()
        if session_row is None:
            connection.rollback()
            return None

        profile_id = connection.execute(
            "INSERT INTO intake_profiles (student_id, name, class_year, captured_at) VALUES (?, ?, ?, ?)",
            (session_row["student_id"], name, class_year, now),
        ).lastrowid
        for interest in interests:
            connection.execute(
                "INSERT INTO profile_interests (profile_id, interest) VALUES (?, ?)",
                (profile_id, interest),
            )
        for major in majors:
            connection.execute(
                "INSERT INTO profile_majors (profile_id, program, status) VALUES (?, ?, ?)",
                (profile_id, major["program"], major["status"]),
            )
        for minor in minors:
            connection.execute(
                "INSERT INTO profile_minors (profile_id, program, status) VALUES (?, ?, ?)",
                (profile_id, minor["program"], minor["status"]),
            )
        for course in courses:
            connection.execute(
                "INSERT INTO profile_courses (profile_id, course_id, code, status) VALUES (?, ?, ?, ?)",
                (profile_id, course["course_id"], course["code"], course["status"]),
            )
        connection.execute(
            "UPDATE chat_sessions SET profile_id = ? WHERE id = ?",
            (profile_id, session_row["id"]),
        )
        connection.commit()
    finally:
        connection.close()

    return get_profile_by_token(db_path, token)


def get_profile_by_token(db_path, token):
    """Return the current intake profile for the session behind `token`, or
    None if the token doesn't match a session or that session has no saved
    profile yet.
    """
    connection = connect_readwrite(db_path)
    try:
        row = connection.execute(
            "SELECT ip.* FROM chat_sessions cs "
            "JOIN intake_profiles ip ON ip.id = cs.profile_id "
            "WHERE cs.token = ?",
            (token,),
        ).fetchone()
        if row is None:
            return None

        profile_id = row["id"]
        interests = [
            r["interest"]
            for r in connection.execute(
                "SELECT interest FROM profile_interests WHERE profile_id = ? ORDER BY interest",
                (profile_id,),
            ).fetchall()
        ]
        majors = [
            {"program": r["program"], "status": r["status"]}
            for r in connection.execute(
                "SELECT program, status FROM profile_majors WHERE profile_id = ? ORDER BY id",
                (profile_id,),
            ).fetchall()
        ]
        minors = [
            {"program": r["program"], "status": r["status"]}
            for r in connection.execute(
                "SELECT program, status FROM profile_minors WHERE profile_id = ? ORDER BY id",
                (profile_id,),
            ).fetchall()
        ]
        courses = [
            {"course_id": r["course_id"], "code": r["code"], "status": r["status"]}
            for r in connection.execute(
                "SELECT course_id, code, status FROM profile_courses WHERE profile_id = ? ORDER BY id",
                (profile_id,),
            ).fetchall()
        ]
        return {
            "profile_id": profile_id,
            "name": row["name"],
            "class_year": row["class_year"],
            "captured_at": row["captured_at"],
            "interests": interests,
            "majors": majors,
            "minors": minors,
            "courses": courses,
        }
    finally:
        connection.close()


def delete_session(db_path, session_id, student_id, last_active_before):
    """Delete a session's chat_sessions row and its student row (cascading
    to every profile/child row via existing FKs), but only if the row is
    still stale as of `last_active_before` at delete time.

    The `chat_sessions` delete is conditional on `last_active_at <
    last_active_before` — the same cutoff the caller already used to decide
    the row was stale. If that conditional delete affects 0 rows (the
    session was touched active in the gap between the caller reading it and
    this call), the whole thing rolls back as a no-op, so a session that's
    genuinely active by now is never wiped out from under the student using
    it. Only when it does delete 1 row does `students` get deleted too —
    `chat_sessions` before `students`, since `chat_sessions.student_id` is a
    plain REFERENCES with no ON DELETE CASCADE.
    """
    connection = connect_readwrite(db_path)
    try:
        connection.execute("BEGIN")
        cursor = connection.execute(
            "DELETE FROM chat_sessions WHERE id = ? AND last_active_at < ?",
            (session_id, last_active_before),
        )
        if cursor.rowcount == 0:
            connection.rollback()
            return
        connection.execute("DELETE FROM students WHERE id = ?", (student_id,))
        connection.commit()
    finally:
        connection.close()


def session_cutoff(now, idle_minutes):
    """The timestamp before which a session counts as idle: `now` minus
    `idle_minutes`. The one place this formula is written — every caller
    that needs a staleness cutoff (list_idle_sessions, sweep_idle_sessions,
    touch_and_validate) goes through this instead of recomputing it.
    """
    return (datetime.fromisoformat(now) - timedelta(minutes=idle_minutes)).isoformat()


def list_idle_sessions(db_path, now, idle_minutes):
    """Return `{id, student_id}` for every active session idle longer than
    `idle_minutes` as of `now` — strictly greater-than, matching epics.md.
    """
    cutoff = session_cutoff(now, idle_minutes)
    connection = connect_readwrite(db_path)
    try:
        rows = connection.execute(
            "SELECT id, student_id FROM chat_sessions "
            "WHERE status = 'active' AND last_active_at < ?",
            (cutoff,),
        ).fetchall()
        return [{"id": row["id"], "student_id": row["student_id"]} for row in rows]
    finally:
        connection.close()


def touch_last_active(db_path, token, now):
    """Bump last_active_at for a live (status='active') session matching token.

    Returns the updated row, or None if no active row matched — an unknown
    token, or one whose session has ended.
    """
    connection = connect_readwrite(db_path)
    try:
        connection.execute("BEGIN")
        cursor = connection.execute(
            "UPDATE chat_sessions SET last_active_at = ? WHERE token = ? AND status = 'active'",
            (now, token),
        )
        if cursor.rowcount == 0:
            connection.rollback()
            return None
        row = connection.execute(
            "SELECT * FROM chat_sessions WHERE token = ?", (token,)
        ).fetchone()
        connection.commit()
        return dict(row) if row else None
    finally:
        connection.close()


def end_session(db_path, token):
    """Explicitly delete the token's session and student/profile data atomically."""
    connection = connect_readwrite(db_path)
    try:
        connection.execute("BEGIN")
        row = connection.execute("SELECT student_id FROM chat_sessions WHERE token = ?", (token,)).fetchone()
        if row is not None:
            connection.execute("DELETE FROM chat_sessions WHERE token = ?", (token,))
            connection.execute("DELETE FROM students WHERE id = ?", (row["student_id"],))
        connection.commit()
    finally:
        connection.close()
