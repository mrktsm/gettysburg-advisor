"""Read-only SQLite connections. Callers must close their connection."""
import sqlite3
from pathlib import Path

def connect_readonly(path):
    connection = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    return connection
