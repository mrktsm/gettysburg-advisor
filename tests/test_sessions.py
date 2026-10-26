"""Contract checks for anonymous session creation and token validation."""
import re
import sqlite3
import tempfile
import unittest
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.testclient import TestClient

from database.init_user_db import _migrate, _migrate_chat_sessions
from server.app import create_app
from server.routes.sessions import require_session


class UserDatabaseFixture:
    """Shared setup against the real user schema, modeled on
    test_course_lookup.CourseDatabaseFixture.
    """
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.user_db = Path(self.directory.name) / "user_test.db"
        with sqlite3.connect(self.user_db) as con:
            con.executescript(
                (Path(__file__).resolve().parents[1] / "database/user_schema.sql").read_text()
            )
        # A real temp catalog DB with sample courses — Story 1.3's intake
        # routes validate submitted courses against it, mirroring
        # test_course_lookup.CourseDatabaseFixture's own setup.
        self.catalog_db = Path(self.directory.name) / "catalog_test.db"
        with sqlite3.connect(self.catalog_db) as con:
            con.executescript(
                (Path(__file__).resolve().parents[1] / "database/schema.sql").read_text()
            )
            con.executescript("""
                INSERT INTO subjects VALUES ('CS', 'Computer Science'), ('ARTH', 'Art History');
                INSERT INTO courses (course_id, code, subject, catalog_number, title)
                VALUES ('001', 'CS 1', 'CS', '1', 'Example'),
                       ('002', 'CS 2', 'CS', '2', 'Other listing'),
                       ('003', 'CS 9', 'CS', '9', 'Study Away'),
                       ('004', 'ARTH 322', 'ARTH', '322', 'Methods in Art History'),
                       ('005', 'ARTH 322', 'ARTH', '322', 'Methods in Art History');
                UPDATE courses SET administrative = 1 WHERE code = 'CS 9';
            """)


class SessionRouteTests(UserDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db)

        # A throwaway protected route exercising the reusable dependency, the
        # way a later story's route would with Depends(require_session) —
        # without retrofitting /chat or /courses in this story.
        protected = APIRouter()

        @protected.get("/protected")
        def protected_route(session=Depends(require_session)):
            return {"session_id": session["id"]}

        app.include_router(protected)

        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def create_session(self):
        response = self.client.post("/sessions")
        self.assertEqual(response.status_code, 201)
        return response.json()

    def row_for_token(self, token):
        with sqlite3.connect(self.user_db) as con:
            con.row_factory = sqlite3.Row
            return con.execute(
                "SELECT * FROM chat_sessions WHERE token = ?", (token,)
            ).fetchone()

    def test_create_session_returns_token_not_id_or_uuid4(self):
        body = self.create_session()
        token = body["token"]
        self.assertIsInstance(token, str)
        self.assertTrue(token)

        row = self.row_for_token(token)
        self.assertIsNotNone(row)
        self.assertNotEqual(token, str(row["id"]))

        try:
            parsed = uuid.UUID(token, version=4)
            is_uuid4 = parsed.version == 4 and str(parsed) == token.lower()
        except ValueError:
            is_uuid4 = False
        self.assertFalse(is_uuid4)

        # secrets.token_urlsafe(32) shape: base64url alphabet, no padding.
        self.assertTrue(re.fullmatch(r"[A-Za-z0-9_-]+", token))

    def test_two_near_simultaneous_creations_both_succeed_independently(self):
        first = self.create_session()
        second = self.create_session()
        self.assertNotEqual(first["token"], second["token"])
        self.assertIsNotNone(self.row_for_token(first["token"]))
        self.assertIsNotNone(self.row_for_token(second["token"]))

    def test_missing_header_returns_410(self):
        response = self.client.get("/protected")
        self.assertEqual(response.status_code, 410)

    def test_unknown_token_returns_410(self):
        response = self.client.get("/protected", headers={"X-Session-Id": "does-not-exist"})
        self.assertEqual(response.status_code, 410)

    def test_ended_session_returns_410_same_as_unknown(self):
        token = self.create_session()["token"]
        with sqlite3.connect(self.user_db) as con:
            con.execute("UPDATE chat_sessions SET status = 'ended' WHERE token = ?", (token,))

        response = self.client.get("/protected", headers={"X-Session-Id": token})
        self.assertEqual(response.status_code, 410)

    def test_valid_token_succeeds_and_updates_last_active_at(self):
        token = self.create_session()["token"]
        initial_last_active = self.row_for_token(token)["last_active_at"]

        response = self.client.get("/protected", headers={"X-Session-Id": token})
        self.assertEqual(response.status_code, 200)

        first_last_active = self.row_for_token(token)["last_active_at"]
        self.assertGreaterEqual(first_last_active, initial_last_active)

        response = self.client.get("/protected", headers={"X-Session-Id": token})
        self.assertEqual(response.status_code, 200)

        second_last_active = self.row_for_token(token)["last_active_at"]
        self.assertGreater(second_last_active, first_last_active)


class MigrationTests(unittest.TestCase):
    """database.init_user_db._migrate_chat_sessions against a pre-story-shaped
    table (no token / last_active_at columns) and against one left
    half-migrated, as an interrupted run would leave it.
    """

    PRE_STORY_SCHEMA = """
        CREATE TABLE students (
            id INTEGER PRIMARY KEY,
            external_id TEXT UNIQUE,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE chat_sessions (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES students(id),
            profile_id INTEGER,
            target_term TEXT,
            target_load INTEGER,
            primary_intent TEXT,
            started_at TEXT NOT NULL,
            ended_at TEXT,
            status TEXT NOT NULL DEFAULT 'active'
        );
    """

    def _seeded_connection(self):
        connection = sqlite3.connect(":memory:")
        connection.row_factory = sqlite3.Row
        connection.executescript(self.PRE_STORY_SCHEMA)
        connection.execute(
            "INSERT INTO students (id, external_id, created_at, updated_at) VALUES (1, NULL, 't0', 't0')"
        )
        connection.execute(
            "INSERT INTO chat_sessions (id, student_id, started_at) VALUES (1, 1, 't0')"
        )
        connection.commit()
        return connection

    def test_pre_story_table_is_fully_backfilled(self):
        connection = self._seeded_connection()

        changed = _migrate_chat_sessions(connection)
        connection.commit()
        self.assertTrue(changed)

        row = connection.execute("SELECT * FROM chat_sessions WHERE id = 1").fetchone()
        self.assertIsNotNone(row["token"])
        self.assertIsNotNone(row["last_active_at"])

        # A second run is a no-op and leaves the already-backfilled token alone.
        changed_again = _migrate_chat_sessions(connection)
        connection.commit()
        self.assertFalse(changed_again)
        row_again = connection.execute("SELECT * FROM chat_sessions WHERE id = 1").fetchone()
        self.assertEqual(row_again["token"], row["token"])

    def test_interrupted_migration_self_heals_on_second_run(self):
        """SQLite autocommits each ALTER TABLE independently of the backfill
        and the caller's commit, so an interruption between them can leave a
        column present but NULL on an existing row. Simulate exactly that
        (columns added, row never backfilled) and confirm a later run heals it.
        """
        connection = self._seeded_connection()
        connection.execute("ALTER TABLE chat_sessions ADD COLUMN token TEXT")
        connection.execute("ALTER TABLE chat_sessions ADD COLUMN last_active_at TEXT")
        connection.commit()

        row_before = connection.execute("SELECT * FROM chat_sessions WHERE id = 1").fetchone()
        self.assertIsNone(row_before["token"])
        self.assertIsNone(row_before["last_active_at"])

        changed = _migrate_chat_sessions(connection)
        connection.commit()
        self.assertTrue(changed)

        row_after = connection.execute("SELECT * FROM chat_sessions WHERE id = 1").fetchone()
        self.assertIsNotNone(row_after["token"])
        self.assertIsNotNone(row_after["last_active_at"])


class ProfileCoursesMigrationTests(unittest.TestCase):
    """database.init_user_db._migrate against a pre-story-shaped database
    (no profile_courses table at all), exercising the dispatch branch
    `_migrate` adds for it — never run by any fixture that builds straight
    from the current user_schema.sql, which already has the table.
    """

    PRE_STORY_SCHEMA = """
        CREATE TABLE students (
            id INTEGER PRIMARY KEY,
            external_id TEXT UNIQUE,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE intake_profiles (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
            class_year TEXT,
            captured_at TEXT NOT NULL
        );
    """

    def _seeded_connection(self):
        connection = sqlite3.connect(":memory:")
        connection.row_factory = sqlite3.Row
        connection.executescript(self.PRE_STORY_SCHEMA)
        connection.execute(
            "INSERT INTO students (id, external_id, created_at, updated_at) VALUES (1, NULL, 't0', 't0')"
        )
        connection.execute(
            "INSERT INTO intake_profiles (id, student_id, class_year, captured_at) VALUES (1, 1, 'First-year', 't0')"
        )
        connection.commit()
        return connection

    def test_table_is_created_and_second_run_is_noop(self):
        connection = self._seeded_connection()

        changed = _migrate(connection)
        connection.commit()
        self.assertTrue(changed)

        tables = {row[0] for row in connection.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        )}
        self.assertIn("profile_courses", tables)

        connection.execute(
            "INSERT INTO profile_courses (profile_id, course_id, code, status) VALUES (1, '001', 'CS 1', 'completed')"
        )
        connection.commit()
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO profile_courses (profile_id, course_id, code, status) VALUES (1, '001', 'CS 1', 'current')"
            )
        connection.rollback()

        # A second run is a no-op — the table already exists.
        changed_again = _migrate(connection)
        connection.commit()
        self.assertFalse(changed_again)


if __name__ == "__main__":
    unittest.main()
