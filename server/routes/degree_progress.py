from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from server.routes.sessions import require_session
from server.services import degree_progress as degree_progress_service

router = APIRouter(prefix="/degree-progress", tags=["degree-progress"])


def _status_code(result):
    """200 on success, including the defensive `no_profile` race (empty
    `lines`, not an error -- the client never calls this route unless it
    already knows a profile exists); 410 for a session problem, matching
    `require_session`'s own convention elsewhere.

    Unlike `intake.py`'s own `_status_code`, this route has no payload to
    validate (the only input is the path's `program_id`), so there is no
    422 case here -- anything besides `ok`/`no_profile` is a session
    problem.
    """
    if result["status"] in ("ok", "no_profile"):
        return 200
    return 410


@router.get("/{program_id}")
def read_progress(program_id: str, request: Request, session=Depends(require_session)):
    """The evaluated requirement-line progress for one program against the
    session's own saved profile (Story 3.2). Mirrors `intake.py`'s
    GET-route shape (`require_session`, `request.app.state.*`), but needs
    its own status-code mapping -- see `_status_code`.
    """
    result = degree_progress_service.get_progress_for_session(
        program_id=program_id,
        token=session["token"],
        user_db_path=request.app.state.user_database_path,
        requirements_db_path=request.app.state.requirements_database_path,
        catalog_db_path=request.app.state.database_path,
    )
    return JSONResponse(status_code=_status_code(result), content=result)
