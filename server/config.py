"""Configuration shared by CLI and HTTP service; relative paths use repo root."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def openrouter_models():
    """Prefer the configured model, then let OpenRouter select a replacement."""
    primary = os.environ.get("OPENROUTER_MODEL", "google/gemini-3.5-flash-lite").strip()
    if not primary:
        raise ValueError("OPENROUTER_MODEL must not be empty")
    backups = os.environ.get("OPENROUTER_FALLBACK_MODELS", "openrouter/auto").split(",")
    return list(dict.fromkeys([primary, *(model.strip() for model in backups if model.strip())]))

def database_path():
    path = Path(os.environ.get("DATABASE_PATH", "database/course_advising.db")).expanduser()
    return path if path.is_absolute() else ROOT / path

def user_database_path():
    path = Path(os.environ.get("USER_DATABASE_PATH", "database/user_data.db")).expanduser()
    return path if path.is_absolute() else ROOT / path

def requirements_database_path():
    path = Path(os.environ.get("REQUIREMENTS_DATABASE_PATH", "database/requirements.db")).expanduser()
    return path if path.is_absolute() else ROOT / path

def session_idle_minutes():
    value = int(os.environ.get("SESSION_IDLE_MINUTES", "120"))
    if value <= 0:
        raise ValueError(f"SESSION_IDLE_MINUTES must be a positive integer, got {value}")
    return value

def smtp_settings():
    """SMTP relay config for `services/email.py` (NFR-5: env vars only, read
    here and nowhere else). Returns `None` when `SMTP_HOST` is unset so "not
    configured" is an ordinary falsy value, not a raised exception — the
    caller treats it as an expected failure branch, not a crash.
    """
    host = os.environ.get("SMTP_HOST")
    if not host:
        return None
    return {
        "host": host,
        "port": int(os.environ.get("SMTP_PORT", "587")),
        "user": os.environ.get("SMTP_USER"),
        "password": os.environ.get("SMTP_PASSWORD"),
        "from_address": os.environ.get("SMTP_FROM") or os.environ.get("SMTP_USER"),
    }
