"""Row-level access to user_data.db for anonymous sessions.

The sole module that opens user_data.db (AD-1) — server/services/session.py
is the only caller, and every other module goes through it instead.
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
