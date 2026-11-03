import logging
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from server.config import smtp_settings
from server.routes.sessions import require_session
from server.services import intake as intake_service
from server.services.email import send_intake_export

router = APIRouter(prefix="/intake", tags=["intake"])
logger = logging.getLogger(__name__)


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
    email: str | None = None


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


def _send_export_email(to_address, profile):
    """Attempts the post-save email send (FR-42). Never raises past this
    function — a missing SMTP config or any `smtplib`/network failure is
    reported back as a plain-language `(email_status, email_message)` pair,
    never the raw exception text (NFR-6).

    `export_payload` is the server-validated submission re-serialized from
    the just-saved `profile` (class_year/interests/majors/minors/courses) —
    never the raw client payload, so the export can't diverge from what was
    actually saved.
    """
    try:
        config = smtp_settings()
        if config is None:
            return "failed", "Email could not be sent: the email relay isn't configured."
        export_payload = {
            "class_year": profile["class_year"],
            "interests": profile["interests"],
            "majors": profile["majors"],
            "minors": profile["minors"],
            "courses": profile["courses"],
        }
        send_intake_export(config, to_address, export_payload, summary_pdf_bytes=None)
    except Exception:
        # The raw cause stays server-side only (NFR-6) — an operator can see
        # it in logs, but it never reaches the client.
        logger.exception("Intake export email failed to send")
        return "failed", "Email could not be sent. Your answers were still saved."
    return "sent", None


@router.post("/profile")
def submit_profile(payload: IntakeSubmission, request: Request, session=Depends(require_session)):
    """Saves one intake submission via `services/intake.py: update_profile`
    (AD-4's single mutation path). 200 on success, 422 on a validation error
    (an out-of-range class year, an unrecognized program, or a course not in
    the catalog) — never an unhandled exception.

    When `payload.email` is given (non-blank), a save that already
    succeeded triggers a best-effort export email (FR-42); a send failure
    never fails or rolls back the save — it's reported as sibling
    `email_status`/`email_message` keys in the same response envelope.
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
    email_address = (payload.email or "").strip()
    if result["status"] == "ok" and email_address:
        email_status, email_message = _send_export_email(email_address, result["profile"])
        result = {**result, "email_status": email_status}
        if email_message is not None:
            result["email_message"] = email_message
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
