"""Session create/validate orchestration.

The one place routes call for anonymous-session work (AD-6/AD-7) — never
server/stores/session_store directly.
"""
import secrets
from datetime import datetime, timezone

from server.stores import session_store


def _now():
    return datetime.now(timezone.utc).isoformat()


def create_session(db_path):
    """Create a new anonymous session.

    Returns the full chat_sessions row (dict), including its token. The token
    is secrets.token_urlsafe(32) — never the row's integer id, never a UUID4.
    """
    token = secrets.token_urlsafe(32)
    return session_store.create_session(db_path, token, _now())


def touch_and_validate(db_path, token):
    """Validate a session token and bump last_active_at if it's live.

    Returns the live chat_sessions row, or None if the token is missing,
    unknown, or belongs to an ended session — the three cases a caller
    should treat identically (410 Gone).
    """
    if not token:
        return None
    return session_store.touch_last_active(db_path, token, _now())
