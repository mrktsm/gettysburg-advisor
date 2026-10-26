"""Row-level access to user_data.db for anonymous sessions and intake profiles.

The sole module that opens user_data.db (AD-1) — server/services/session.py
and server/services/intake.py are its only callers, and every other module
goes through one of those two instead.
"""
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


def save_profile(db_path, token, class_year, interests, majors, minors, now, courses=None):
    """Create a new intake_profiles row (+ child rows) for the student behind
    `token`, and point chat_sessions.profile_id at it — the newest row for a
    student is always the current profile, older rows are history.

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
            "INSERT INTO intake_profiles (student_id, class_year, captured_at) VALUES (?, ?, ?)",
            (session_row["student_id"], class_year, now),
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
            "class_year": row["class_year"],
            "captured_at": row["captured_at"],
            "interests": interests,
            "majors": majors,
            "minors": minors,
            "courses": courses,
        }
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
