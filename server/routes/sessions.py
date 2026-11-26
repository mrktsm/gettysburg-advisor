from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel

from server.services import session as session_service

router = APIRouter(tags=["sessions"])


class SessionCreated(BaseModel):
    token: str


@router.post("/sessions", status_code=201, response_model=SessionCreated)
def create_session(request: Request):
    """Create a new anonymous session: a students row plus a chat_sessions
    row carrying an unguessable token. The client stores the token and
    resends it as `X-Session-Id` on later requests.
    """
    row = session_service.create_session(db_path=request.app.state.user_database_path)
    return {"token": row["token"]}


def require_session(request: Request, x_session_id: str | None = Header(default=None)):
    """Reusable FastAPI dependency validating `X-Session-Id`.

    Raises `410 Gone` when the header is missing, the token is unknown, or
    its session has ended — the three cases a caller should treat alike.
    Otherwise bumps last_active_at and returns the live chat_sessions row.

    Not wired into `/courses` yet. `/chat` calls `touch_and_validate`
    directly instead of this dependency (same validation, same 410), since
    a session there is optional rather than required — this dependency
    would reject a request with no session at all, which `/chat` must
    still accept (mock replies, the course-list preview).
    """
    row = session_service.touch_and_validate(
        db_path=request.app.state.user_database_path, token=x_session_id
    )
    if row is None:
        raise HTTPException(status_code=410, detail="Session is missing, unknown, or has ended.")
    return row


@router.delete("/sessions", status_code=204)
def end_session(request: Request, x_session_id: str | None = Header(default=None)):
    """Idempotently end the caller's session, deleting its temporary profile data."""
    if not x_session_id:
        raise HTTPException(status_code=410, detail="Session token required.")
    session_service.end_session(request.app.state.user_database_path, x_session_id)
    return Response(status_code=204)
