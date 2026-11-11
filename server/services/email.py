"""The one side-effecting email service this story adds (AD-17): a plain
`smtplib` send, provider-agnostic (Gmail app-password or the institutional
`gettysburg.edu` Office365 account — purely an env-var choice via
`server/config.py: smtp_settings()`, never a code branch here).

`send_intake_export` does not catch or translate its own failures — it
raises plainly on any `smtplib`/network error, and the caller (the intake
route) is the one that catches it and turns it into the plain-language
`email_message` that reaches the client (NFR-6: no raw exception text ever
reaches the client).
"""
import json
import smtplib
from email.message import EmailMessage


def send_intake_export(smtp_config, to_address, export_payload, summary_pdf_bytes=None):
    """Email `to_address` a JSON export of `export_payload` (the server-
    validated submission dict, re-serialized after `update_profile`
    succeeds — never the raw client payload), and, when the student chose
    to include it (the plan preview's "also send my profile?" prompt), the
    plan-summary PDF alongside it.

    `summary_pdf_bytes` is `None` for the plain "Export profile" action
    (`POST /intake/export-email`, no plan involved) and real bytes when
    called from `POST /intake/send-plan-pdf` with `include_profile=true`
    (AD-17's attachment slot, wired to real bytes). The subject and body
    name whichever combination is actually attached, rather than always
    describing a profile-only export. `smtp_config` is the dict shape
    returned by `config.smtp_settings()` (never `None` here — the caller
    only calls this function when settings are present).
    """
    msg = EmailMessage()
    msg["From"] = smtp_config["from_address"]
    msg["To"] = to_address
    if summary_pdf_bytes is not None:
        msg["Subject"] = "Your plan summary and profile"
        msg.set_content(
            "Attached are a PDF summary of the course plan you built and a copy of your "
            "saved profile. Keep this email if you'd like to resume from these answers on "
            "a later visit."
        )
    else:
        msg["Subject"] = "Your intake answers"
        msg.set_content(
            "Attached is a copy of the intake answers you submitted. "
            "Keep this email if you'd like to resume from these answers on a later visit."
        )
    msg.add_attachment(
        json.dumps(export_payload, indent=2).encode("utf-8"),
        maintype="application", subtype="json", filename="intake-export.json",
    )
    if summary_pdf_bytes is not None:
        msg.add_attachment(
            summary_pdf_bytes, maintype="application", subtype="pdf", filename="advising-summary.pdf",
        )

    with smtplib.SMTP(smtp_config["host"], smtp_config["port"], timeout=10) as server:
        server.starttls()
        if smtp_config.get("user"):
            server.login(smtp_config["user"], smtp_config["password"])
        server.send_message(msg)


def send_plan_pdf(smtp_config, to_address, pdf_bytes, filename):
    """Email `to_address` the plan-summary PDF the client already built in
    the browser (`client/src/pdf/createPlanPdf.tsx`) — the "Send to Email"
    action beside "Download PDF" (spec: send-plan-pdf-email). Raises plainly
    on any `smtplib`/network error, same as `send_intake_export`; the caller
    (the route) turns that into the plain-language `email_message` the
    client sees (NFR-6).
    """
    msg = EmailMessage()
    msg["Subject"] = "Your plan summary"
    msg["From"] = smtp_config["from_address"]
    msg["To"] = to_address
    msg.set_content("Attached is a PDF summary of the course plan you built.")
    msg.add_attachment(pdf_bytes, maintype="application", subtype="pdf", filename=filename)

    with smtplib.SMTP(smtp_config["host"], smtp_config["port"], timeout=10) as server:
        server.starttls()
        if smtp_config.get("user"):
            server.login(smtp_config["user"], smtp_config["password"])
        server.send_message(msg)
