"""Unit tests for `services/email.py: send_intake_export` (spec-1-6),
mocking `smtplib.SMTP` throughout — no real network call.
"""
import json
import unittest
from unittest.mock import MagicMock, patch

from server.services.email import send_intake_export

SMTP_CONFIG = {
    "host": "smtp.example.com",
    "port": 587,
    "user": "advisor@example.com",
    "password": "secret",
    "from_address": "advisor@example.com",
}

EXPORT_PAYLOAD = {
    "class_year": "First-year",
    "interests": ["Computer Science"],
    "majors": [{"program": "Computer Science", "status": "declared"}],
    "minors": [],
    "courses": [{"course_id": "001", "code": "CS 1", "status": "completed"}],
}


class SendIntakeExportTests(unittest.TestCase):
    @patch("server.services.email.smtplib.SMTP")
    def test_valid_send_logs_in_and_sends_with_json_attachment(self, mock_smtp_class):
        mock_server = MagicMock()
        mock_smtp_class.return_value.__enter__.return_value = mock_server

        send_intake_export(SMTP_CONFIG, "student@example.com", EXPORT_PAYLOAD)

        mock_smtp_class.assert_called_once_with(SMTP_CONFIG["host"], SMTP_CONFIG["port"], timeout=10)
        mock_server.starttls.assert_called_once()
        mock_server.login.assert_called_once_with(SMTP_CONFIG["user"], SMTP_CONFIG["password"])
        mock_server.send_message.assert_called_once()

        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["To"], "student@example.com")
        self.assertEqual(sent_msg["From"], SMTP_CONFIG["from_address"])

        attachments = list(sent_msg.iter_attachments())
        self.assertEqual(len(attachments), 1)
        self.assertEqual(attachments[0].get_filename(), "intake-export.json")
        self.assertEqual(json.loads(attachments[0].get_content()), EXPORT_PAYLOAD)

    @patch("server.services.email.smtplib.SMTP")
    def test_pdf_slot_stays_unattached_when_none(self, mock_smtp_class):
        mock_server = MagicMock()
        mock_smtp_class.return_value.__enter__.return_value = mock_server

        send_intake_export(SMTP_CONFIG, "student@example.com", EXPORT_PAYLOAD, summary_pdf_bytes=None)

        sent_msg = mock_server.send_message.call_args[0][0]
        filenames = [part.get_filename() for part in sent_msg.iter_attachments()]
        self.assertEqual(filenames, ["intake-export.json"])

    @patch("server.services.email.smtplib.SMTP")
    def test_pdf_slot_attaches_when_bytes_given(self, mock_smtp_class):
        mock_server = MagicMock()
        mock_smtp_class.return_value.__enter__.return_value = mock_server

        send_intake_export(SMTP_CONFIG, "student@example.com", EXPORT_PAYLOAD, summary_pdf_bytes=b"%PDF-1.4")

        sent_msg = mock_server.send_message.call_args[0][0]
        filenames = [part.get_filename() for part in sent_msg.iter_attachments()]
        self.assertEqual(filenames, ["intake-export.json", "advising-summary.pdf"])

    @patch("server.services.email.smtplib.SMTP")
    def test_subject_and_body_describe_a_profile_only_export(self, mock_smtp_class):
        mock_server = MagicMock()
        mock_smtp_class.return_value.__enter__.return_value = mock_server

        send_intake_export(SMTP_CONFIG, "student@example.com", EXPORT_PAYLOAD)

        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["Subject"], "Your intake answers")
        body = sent_msg.get_body(("plain",)).get_content()
        self.assertIn("intake answers you submitted", body)
        self.assertNotIn("PDF", body)
        self.assertNotIn("plan", body)

    @patch("server.services.email.smtplib.SMTP")
    def test_subject_and_body_describe_both_attachments_when_a_pdf_is_included(self, mock_smtp_class):
        mock_server = MagicMock()
        mock_smtp_class.return_value.__enter__.return_value = mock_server

        send_intake_export(SMTP_CONFIG, "student@example.com", EXPORT_PAYLOAD, summary_pdf_bytes=b"%PDF-1.4")

        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["Subject"], "Your plan summary and profile")
        body = sent_msg.get_body(("plain",)).get_content()
        self.assertIn("PDF summary of the course plan", body)
        self.assertIn("saved profile", body)

    @patch("server.services.email.smtplib.SMTP")
    def test_send_failure_raises_plainly_and_is_not_swallowed(self, mock_smtp_class):
        mock_server = MagicMock()
        mock_smtp_class.return_value.__enter__.return_value = mock_server
        mock_server.send_message.side_effect = OSError("relay unreachable")

        with self.assertRaises(OSError):
            send_intake_export(SMTP_CONFIG, "student@example.com", EXPORT_PAYLOAD)

    @patch("server.services.email.smtplib.SMTP")
    def test_login_skipped_when_no_user_configured(self, mock_smtp_class):
        mock_server = MagicMock()
        mock_smtp_class.return_value.__enter__.return_value = mock_server
        config = {**SMTP_CONFIG, "user": None, "password": None}

        send_intake_export(config, "student@example.com", EXPORT_PAYLOAD)

        mock_server.login.assert_not_called()
        mock_server.send_message.assert_called_once()


if __name__ == "__main__":
    unittest.main()
