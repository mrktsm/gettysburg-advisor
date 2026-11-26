import logging
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Header, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from server.config import smtp_settings
from server.routes.sessions import require_session
from server.services import intake as intake_service
from server.services.email import send_intake_export, send_plan_pdf

router = APIRouter(prefix="/intake", tags=["intake"])
logger = logging.getLogger(__name__)

# A generated plan PDF is a few pages of text — anything past this is not
# one, so a request this large is rejected outright rather than attempted.
MAX_PLAN_PDF_BYTES = 10 * 1024 * 1024


class ProgramSelection(BaseModel):
    program: str = Field(min_length=1)
    status: Literal["declared", "intended"] = "intended"


class CourseSelection(BaseModel):
    course_id: str = Field(min_length=1)
    code: str = Field(min_length=1)
    status: Literal["completed", "current"]


class IntakeSubmission(BaseModel):
    class_year: str | None = None
    name: str | None = None
    interests: list[str] = Field(default_factory=list)
    majors: list[ProgramSelection] = Field(default_factory=list)
    minors: list[ProgramSelection] = Field(default_factory=list)
    courses: list[CourseSelection] = Field(default_factory=list)


class ExportEmailRequest(BaseModel):
    email: str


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


def _send_export_email(to_address, profile, summary_pdf_bytes=None):
    """Attempts the export email send (FR-42), always as an explicit action
    (`POST /intake/export-email`, or `POST /intake/send-plan-pdf` with
    `include_profile=true`) — never a side effect of saving. Never raises
    past this function — a missing SMTP config or any `smtplib`/network
    failure is reported back as a plain-language `(email_status,
    email_message)` pair, never the raw exception text (NFR-6).

    `export_payload` is the server-validated profile re-serialized from the
    currently-saved `profile` (class_year/interests/majors/minors/courses),
    plus `to_address` itself (so the file records which address it was sent
    to, and a later upload can pre-fill it) — never the raw client payload,
    so the export can't diverge from what was actually saved. `summary_pdf_bytes`
    rides along as an attachment when the student chose to include the plan
    PDF with their profile (AD-17's slot, finally wired to real bytes).
    """
    try:
        config = smtp_settings()
        if config is None:
            return "failed", "Email could not be sent: the email relay isn't configured."
        export_payload = {
            "email": to_address,
            "name": profile.get("name"),
            "class_year": profile["class_year"],
            "interests": profile["interests"],
            "majors": profile["majors"],
            "minors": profile["minors"],
            "courses": profile["courses"],
        }
        send_intake_export(config, to_address, export_payload, summary_pdf_bytes=summary_pdf_bytes)
    except Exception:
        # The raw cause stays server-side only (NFR-6) — an operator can see
        # it in logs, but it never reaches the client.
        logger.exception("Intake export email failed to send")
        return "failed", "Email could not be sent. Your answers were still saved."
    return "sent", None


def _invalid_email_response(message="Please use a Gettysburg email address (ending in @gettysburg.edu)."):
    return JSONResponse(status_code=422, content={"status": "error", "reason": "invalid", "message": message})


def _send_plan_pdf_email(to_address, pdf_bytes, filename):
    """Mirrors `_send_export_email`'s never-raise-past-here contract (NFR-6),
    for the "Send to Email" button beside "Download PDF" on the plan
    summary preview — independent of any saved profile, since the plan
    itself doesn't require one (spec: send-plan-pdf-email).
    """
    try:
        config = smtp_settings()
        if config is None:
            return "failed", "Email could not be sent: the email relay isn't configured."
        send_plan_pdf(config, to_address, pdf_bytes, filename)
    except Exception:
        logger.exception("Plan PDF email failed to send")
        return "failed", "Email could not be sent. You can still download the PDF."
    return "sent", None


@router.post("/send-plan-pdf")
async def send_plan_pdf_route(
    request: Request,
    email: str = Form(...),
    pdf: UploadFile = File(...),
    include_profile: bool = Form(False),
    x_session_id: str | None = Header(default=None),
):
    """Emails the plan-summary PDF the client built in the browser to
    `email` (a `@gettysburg.edu` address) — an explicit action from the
    plan preview's "Send to Email" button. No session or saved profile is
    required for the PDF itself; `include_profile` is the student's own
    choice, from the preview's "also send my profile?" prompt, to attach it
    too so they can resume from it on a later visit (AD-17's PDF-attachment
    slot, finally wired to real bytes) — silently falls back to the PDF
    alone if there's no session or no saved profile to attach, rather than
    failing the whole send over a missing optional extra. 200 with
    `email_status` either way (NFR-6); 422 only for a bad address or an
    oversized/missing file.
    """
    email_address = email.strip()
    if not email_address or not email_address.lower().endswith("@gettysburg.edu"):
        return _invalid_email_response()

    pdf_bytes = await pdf.read()
    if not pdf_bytes:
        return _invalid_email_response("No PDF was attached.")
    if len(pdf_bytes) > MAX_PLAN_PDF_BYTES:
        return _invalid_email_response("That PDF is too large to send.")

    filename = pdf.filename or "advising-summary.pdf"
    profile = None
    if include_profile and x_session_id:
        profile_result = intake_service.get_profile(db_path=request.app.state.user_database_path, token=x_session_id)
        if profile_result["status"] == "ok":
            profile = profile_result["profile"]

    if profile is not None:
        email_status, email_message = _send_export_email(email_address, profile, summary_pdf_bytes=pdf_bytes)
    else:
        email_status, email_message = _send_plan_pdf_email(email_address, pdf_bytes, filename)
    result = {"status": "ok", "email_status": email_status}
    if email_message is not None:
        result["email_message"] = email_message
    return JSONResponse(status_code=200, content=result)


@router.post("/profile")
def submit_profile(payload: IntakeSubmission, request: Request, session=Depends(require_session)):
    """Saves one intake submission via `services/intake.py: update_profile`
    (AD-4's single mutation path). 200 on success, 422 on a validation error
    (an out-of-range class year, an unrecognized program, or a course not in
    the catalog) — never an unhandled exception. Never sends or triggers an
    export email itself — that's always `POST /intake/export-email`,
    a separate, explicit action the student chooses after saving.
    """
    result = intake_service.update_profile(
        db_path=request.app.state.user_database_path,
        token=session["token"],
        class_year=payload.class_year,
        name=payload.name,
        interests=payload.interests,
        majors=[selection.model_dump() for selection in payload.majors],
        minors=[selection.model_dump() for selection in payload.minors],
        courses=[selection.model_dump() for selection in payload.courses],
        catalog_db_path=request.app.state.database_path,
        now=_now(),
    )
    return JSONResponse(status_code=_status_code(result), content=result)


@router.post("/export-email")
def export_email(payload: ExportEmailRequest, request: Request, session=Depends(require_session)):
    """Emails the student's already-saved profile as a structured JSON
    export to `payload.email` (FR-42) — an explicit action, independent of
    `POST /intake/profile`'s save, callable any time after a profile
    exists (from `IntakeBoard`'s post-save prompt or `ProfilePanel`'s
    "Export profile" button; both call this same endpoint).

    `email` must be a `@gettysburg.edu` address, checked before anything is
    attempted (422, same convention as `class_year`'s fail-fast validation
    elsewhere) — defense-in-depth, since every caller already fixes the
    domain as a non-editable suffix client-side. A send failure (bad relay,
    SMTP down) is reported as `email_status: "failed"` with a plain-language
    `email_message` — 200, never a 500 (NFR-6) — since nothing was being
    saved for it to roll back in the first place.
    """
    email_address = payload.email.strip()
    if not email_address or not email_address.lower().endswith("@gettysburg.edu"):
        return JSONResponse(status_code=422, content={
            "status": "error",
            "reason": "invalid",
            "message": "Please use a Gettysburg email address (ending in @gettysburg.edu).",
        })

    profile_result = intake_service.get_profile(
        db_path=request.app.state.user_database_path,
        token=session["token"],
    )
    if profile_result["status"] != "ok":
        return JSONResponse(status_code=_status_code(profile_result), content=profile_result)
    if profile_result["profile"] is None:
        return JSONResponse(status_code=422, content={
            "status": "error",
            "reason": "invalid",
            "message": "Complete your profile before exporting it.",
        })

    email_status, email_message = _send_export_email(email_address, profile_result["profile"])
    result = {"status": "ok", "email_status": email_status}
    if email_message is not None:
        result["email_message"] = email_message
    return JSONResponse(status_code=200, content=result)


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
