"""Configuration shared by CLI and HTTP service; relative paths use repo root."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def database_path():
    path = Path(os.environ.get("DATABASE_PATH", "database/course_advising.db")).expanduser()
    return path if path.is_absolute() else ROOT / path

def user_database_path():
    path = Path(os.environ.get("USER_DATABASE_PATH", "database/user_data.db")).expanduser()
    return path if path.is_absolute() else ROOT / path
