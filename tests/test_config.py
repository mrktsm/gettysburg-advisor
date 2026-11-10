"""Unit tests for `server/config.py: smtp_settings` (spec-1-6) — the one
branch of config.py otherwise only ever exercised mocked-away in
test_intake.py's route-level tests.
"""
import os
import unittest
from unittest.mock import patch

from server.config import smtp_settings


class SmtpSettingsTests(unittest.TestCase):
    def test_host_unset_returns_none(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertIsNone(smtp_settings())

    def test_host_set_with_no_from_falls_back_to_user(self):
        env = {
            "SMTP_HOST": "smtp.example.com",
            "SMTP_USER": "advisor@example.com",
            "SMTP_PASSWORD": "secret",
        }
        with patch.dict(os.environ, env, clear=True):
            settings = smtp_settings()
        self.assertEqual(settings["from_address"], "advisor@example.com")

    def test_from_address_overrides_user_when_both_set(self):
        env = {
            "SMTP_HOST": "smtp.example.com",
            "SMTP_USER": "advisor@example.com",
            "SMTP_FROM": "noreply@example.com",
        }
        with patch.dict(os.environ, env, clear=True):
            settings = smtp_settings()
        self.assertEqual(settings["from_address"], "noreply@example.com")

    def test_default_port_is_587_as_an_int(self):
        with patch.dict(os.environ, {"SMTP_HOST": "smtp.example.com"}, clear=True):
            settings = smtp_settings()
        self.assertEqual(settings["port"], 587)
        self.assertIsInstance(settings["port"], int)

    def test_explicit_port_is_read_as_an_int(self):
        env = {"SMTP_HOST": "smtp.example.com", "SMTP_PORT": "465"}
        with patch.dict(os.environ, env, clear=True):
            settings = smtp_settings()
        self.assertEqual(settings["port"], 465)


if __name__ == "__main__":
    unittest.main()
