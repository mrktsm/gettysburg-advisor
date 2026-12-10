from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from server.routes.sessions import require_session
from server.services import degree_progress as degree_progress_service

router = APIRouter(prefix="/degree-progress", tags=["degree-progress"])


def _status_code(result):
    """200 on success -- `/degree-progress/{program_id}` (in practice, only
    ever called with "curriculum") no longer has a `no_profile` terminal
    state at all; a session with no saved profile just gets a checklist
    with everything "not met", the same `"ok"` shape as any other -- and,
    since spec-4-4 (mirrored unchanged by spec-4-5), the
    `/degree-progress/major`/`/degree-progress/minor`-only terminal state
    `not_applicable` (undecided) -- not an error, 200 with an empty
    `programs` list; 410 for a session problem, matching `require_session`'s
    own convention elsewhere.

    As of spec-4-7, a declared/intended selection with no authored
    checklist yet (FR-8a) is no longer a top-level status -- it's that
    selection's own `available: false` entry inside a 200 `"ok"` `programs`
    list, so there's no longer a top-level `"unavailable"` branch here.

    Unlike `intake.py`'s own `_status_code`, this route has no payload to
    validate (the only input is the path's `program_id`), so there is no
    422 case here -- anything besides those three statuses is a session
    problem.
    """
    if result["status"] in ("ok", "no_profile", "not_applicable"):
        return 200
    return 410


@router.get("/major")
def read_major_progress(request: Request, session=Depends(require_session)):
    """The evaluated requirement-line progress for the session's own
    declared/intended major (spec-4-4) -- registered *before* `/{program_id}`
    below, or FastAPI's path matching would swallow this literal `major`
    path segment as a `program_id` value first.
    """
    result = degree_progress_service.get_major_progress_for_session(
        token=session["token"],
        user_db_path=request.app.state.user_database_path,
        requirements_db_path=request.app.state.requirements_database_path,
        catalog_db_path=request.app.state.database_path,
    )
    return JSONResponse(status_code=_status_code(result), content=result)


@router.get("/minor")
def read_minor_progress(request: Request, session=Depends(require_session)):
    """The evaluated requirement-line progress for the session's own
    declared/intended minor (spec-4-5) -- same mechanism as `/major` above,
    mirrored, registered before `/{program_id}` for the same ordering
    reason.
    """
    result = degree_progress_service.get_minor_progress_for_session(
        token=session["token"],
        user_db_path=request.app.state.user_database_path,
        requirements_db_path=request.app.state.requirements_database_path,
        catalog_db_path=request.app.state.database_path,
    )
    return JSONResponse(status_code=_status_code(result), content=result)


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
