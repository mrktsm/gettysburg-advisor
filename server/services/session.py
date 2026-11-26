"""Session create/validate orchestration.

The one place routes call for anonymous-session work (AD-6/AD-7) — never
server/stores/session_store directly.
"""
import logging
import secrets
from datetime import datetime, timezone

from server import config
from server.stores import session_store

logger = logging.getLogger(__name__)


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
    should treat identically (410 Gone). A token whose session is already
    stale (idle longer than config.session_idle_minutes()) is deleted on the
    spot via the shared delete_session path instead of being revived.
    """
    if not token:
        logger.warning("Session rejected: no token given")
        return None
    row = session_store.get_by_token(db_path, token)
    if row is None:
        logger.warning("Session rejected: token %r matches no row", token[:12])
        return None

    now = _now()
    cutoff = session_store.session_cutoff(now, config.session_idle_minutes())
    if row["last_active_at"] < cutoff:
        logger.warning(
            "Session rejected: token %r idle since %s, cutoff %s (deleting)",
            token[:12], row["last_active_at"], cutoff,
        )
        session_store.delete_session(db_path, row["id"], row["student_id"], cutoff)
        return None

    touched = session_store.touch_last_active(db_path, token, now)
    if touched is None:
        logger.warning(
            "Session rejected: token %r found (status=%r) but touch_last_active matched no row",
            token[:12], row["status"],
        )
    return touched


def sweep_idle_sessions(db_path, now=None, idle_minutes=None):
    """Delete every active session idle longer than idle_minutes as of now.

    Directly callable and testable without any background-task machinery —
    pass explicit now/idle_minutes for a controllable-clock test. Defaults
    to the real clock and config.session_idle_minutes() for the real
    background sweep loop.
    """
    if now is None:
        now = _now()
    if idle_minutes is None:
        idle_minutes = config.session_idle_minutes()

    cutoff = session_store.session_cutoff(now, idle_minutes)
    idle = session_store.list_idle_sessions(db_path, now, idle_minutes)
    for session in idle:
        session_store.delete_session(db_path, session["id"], session["student_id"], cutoff)
    logger.info("Session sweep deleted %d idle session(s)", len(idle))


def end_session(db_path, token):
    """End an anonymous session without keeping its profile rows."""
    session_store.end_session(db_path, token)
