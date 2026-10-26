from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from server.routes.sessions import require_session
from server.services import intake as intake_service

router = APIRouter(prefix="/intake", tags=["intake"])


class ProgramSelection(BaseModel):
    program: str = Field(min_length=1)
    status: Literal["declared", "intended"] = "intended"


class CourseSelection(BaseModel):
    course_id: str = Field(min_length=1)
    code: str = Field(min_length=1)
    status: Literal["completed", "current"]


class IntakeSubmission(BaseModel):
    class_year: str
    interests: list[str] = Field(default_factory=list)
    majors: list[ProgramSelection] = Field(default_factory=list)
    minors: list[ProgramSelection] = Field(default_factory=list)
    courses: list[CourseSelection] = Field(default_factory=list)


def _now():
    return datetime.now(timezone.utc).isoformat()


def _status_code(result):
    """200 on success; 410 for a session problem (matching `require_session`'s
    own convention elsewhere), 422 for a payload-validation error."""
    if result["status"] == "ok":
        return 200
    return 410 if result.get("reason") == "session_not_found" else 422


@router.get("/catalogs")
def catalogs(request: Request):
    """The browsable option lists (interests/majors/minors/courses) the
    client's catalog-search fields search and auto-complete against.
    """
    return intake_service.get_catalogs(request.app.state.database_path)


@router.post("/profile")
def submit_profile(payload: IntakeSubmission, request: Request, session=Depends(require_session)):
    """Saves one intake submission via `services/intake.py: update_profile`
    (AD-4's single mutation path). 200 on success, 422 on a validation error
    (an out-of-range class year, an unrecognized program, or a course not in
    the catalog) — never an unhandled exception.
    """
    result = intake_service.update_profile(
        db_path=request.app.state.user_database_path,
        token=session["token"],
        class_year=payload.class_year,
        interests=payload.interests,
        majors=[selection.model_dump() for selection in payload.majors],
        minors=[selection.model_dump() for selection in payload.minors],
        courses=[selection.model_dump() for selection in payload.courses],
        catalog_db_path=request.app.state.database_path,
        now=_now(),
    )
    return JSONResponse(status_code=_status_code(result), content=result)


@router.get("/profile")
def read_profile(request: Request, session=Depends(require_session)):
    """Resume-on-refresh read side. Mirrors `POST /intake/profile`'s
    status-code pattern: the envelope's own `status` decides the HTTP code,
    not an unconditional 200.
    """
    result = intake_service.get_profile(
        db_path=request.app.state.user_database_path,
        token=session["token"],
    )
    return JSONResponse(status_code=_status_code(result), content=result)
