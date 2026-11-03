from fastapi import APIRouter, Header, HTTPException, Request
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

    Not wired into `/chat` or `/courses` yet; later routes adopt it with
    `Depends(require_session)`.
    """
    row = session_service.touch_and_validate(
        db_path=request.app.state.user_database_path, token=x_session_id
    )
    if row is None:
        raise HTTPException(status_code=410, detail="Session is missing, unknown, or has ended.")
    return row
