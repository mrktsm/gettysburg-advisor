"""Contract checks for anonymous session creation and token validation."""
import re
import sqlite3
import tempfile
import time
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import APIRouter, Depends
from fastapi.testclient import TestClient

import server.app as app_module
from database.init_user_db import _migrate, _migrate_chat_sessions
from server.app import create_app
from server.routes.sessions import require_session
from server.services import session as session_service
from server.stores import session_store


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

    def test_stale_token_is_deleted_on_request_and_returns_410(self):
        token = self.create_session()["token"]
        student_id = self.row_for_token(token)["student_id"]
        stale = (datetime.now(timezone.utc) - timedelta(minutes=121)).isoformat()
        with sqlite3.connect(self.user_db) as con:
            con.execute(
                "UPDATE chat_sessions SET last_active_at = ? WHERE token = ?", (stale, token)
            )
            con.commit()

        response = self.client.get("/protected", headers={"X-Session-Id": token})
        self.assertEqual(response.status_code, 410)

        self.assertIsNone(self.row_for_token(token))
        with sqlite3.connect(self.user_db) as con:
            remaining = con.execute(
                "SELECT COUNT(*) FROM students WHERE id = ?", (student_id,)
            ).fetchone()[0]
        self.assertEqual(remaining, 0)

    def test_fresh_token_within_threshold_is_not_deleted(self):
        token = self.create_session()["token"]
        fresh = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        with sqlite3.connect(self.user_db) as con:
            con.execute(
                "UPDATE chat_sessions SET last_active_at = ? WHERE token = ?", (fresh, token)
            )
            con.commit()

        response = self.client.get("/protected", headers={"X-Session-Id": token})
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(self.row_for_token(token))


class SessionSweepTests(UserDatabaseFixture, unittest.TestCase):
    """delete_session / list_idle_sessions / sweep_idle_sessions, exercised
    directly with an explicit, controllable clock — no real waiting, no
    clock-mocking library needed.
    """

    def _seed_session(self, token, last_active_at, status="active"):
        now = "2026-01-01T00:00:00+00:00"
        with sqlite3.connect(self.user_db) as con:
            con.execute("PRAGMA foreign_keys = ON")
            student_id = con.execute(
                "INSERT INTO students (external_id, created_at, updated_at) VALUES (NULL, ?, ?)",
                (now, now),
            ).lastrowid
            profile_id = con.execute(
                "INSERT INTO intake_profiles (student_id, class_year, captured_at) VALUES (?, 'Sophomore', ?)",
                (student_id, now),
            ).lastrowid
            con.execute(
                "INSERT INTO profile_interests (profile_id, interest) VALUES (?, 'AI')",
                (profile_id,),
            )
            con.execute(
                "INSERT INTO profile_majors (profile_id, program, status) VALUES (?, 'CS', 'declared')",
                (profile_id,),
            )
            session_id = con.execute(
                "INSERT INTO chat_sessions "
                "(student_id, profile_id, token, started_at, last_active_at, status) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (student_id, profile_id, token, now, last_active_at, status),
            ).lastrowid
            con.commit()
        return {"session_id": session_id, "student_id": student_id, "profile_id": profile_id}

    def _exists(self, seed):
        with sqlite3.connect(self.user_db) as con:
            return {
                "student": con.execute(
                    "SELECT COUNT(*) FROM students WHERE id = ?", (seed["student_id"],)
                ).fetchone()[0],
                "session": con.execute(
                    "SELECT COUNT(*) FROM chat_sessions WHERE id = ?", (seed["session_id"],)
                ).fetchone()[0],
                "profile": con.execute(
                    "SELECT COUNT(*) FROM intake_profiles WHERE id = ?", (seed["profile_id"],)
                ).fetchone()[0],
                "major": con.execute(
                    "SELECT COUNT(*) FROM profile_majors WHERE profile_id = ?", (seed["profile_id"],)
                ).fetchone()[0],
                "interest": con.execute(
                    "SELECT COUNT(*) FROM profile_interests WHERE profile_id = ?", (seed["profile_id"],)
                ).fetchone()[0],
            }

    def test_sweep_deletes_idle_session_every_table_and_keeps_active_one(self):
        idle = self._seed_session("idle-token", "2026-01-02T09:00:00+00:00")  # 180 min idle
        active = self._seed_session("active-token", "2026-01-02T11:30:00+00:00")  # 30 min idle

        session_service.sweep_idle_sessions(
            self.user_db, now="2026-01-02T12:00:00+00:00", idle_minutes=120
        )

        self.assertEqual(
            self._exists(idle),
            {"student": 0, "session": 0, "profile": 0, "major": 0, "interest": 0},
        )
        self.assertEqual(
            self._exists(active),
            {"student": 1, "session": 1, "profile": 1, "major": 1, "interest": 1},
        )

    def test_sweep_is_a_noop_with_zero_idle_sessions(self):
        active = self._seed_session("only-token", "2026-01-02T11:30:00+00:00")

        session_service.sweep_idle_sessions(
            self.user_db, now="2026-01-02T12:00:00+00:00", idle_minutes=120
        )

        self.assertEqual(self._exists(active)["session"], 1)

    def test_idle_exactly_at_threshold_is_not_swept(self):
        # Strictly greater-than (epics.md's wording): exactly idle_minutes
        # old survives the sweep.
        seed = self._seed_session("boundary-token", "2026-01-02T10:00:00+00:00")

        session_service.sweep_idle_sessions(
            self.user_db, now="2026-01-02T12:00:00+00:00", idle_minutes=120
        )

        self.assertEqual(self._exists(seed)["session"], 1)

    def test_delete_session_is_a_noop_when_row_was_touched_after_the_cutoff(self):
        # The sweep's TOCTOU gap: a concurrent request refreshed
        # last_active_at between list_idle_sessions' read and this call.
        seed = self._seed_session("raced-token", "2026-01-02T09:00:00+00:00")
        cutoff = "2026-01-02T10:00:00+00:00"
        with sqlite3.connect(self.user_db) as con:
            con.execute(
                "UPDATE chat_sessions SET last_active_at = ? WHERE id = ?",
                ("2026-01-02T11:59:00+00:00", seed["session_id"]),
            )
            con.commit()

        session_store.delete_session(self.user_db, seed["session_id"], seed["student_id"], cutoff)

        self.assertEqual(self._exists(seed)["session"], 1)

    def test_list_idle_sessions_returns_only_active_rows_past_cutoff(self):
        idle = self._seed_session("idle-token", "2026-01-02T09:00:00+00:00")
        self._seed_session("active-token", "2026-01-02T11:30:00+00:00")
        self._seed_session("ended-token", "2026-01-02T09:00:00+00:00", status="ended")

        rows = session_store.list_idle_sessions(
            self.user_db, now="2026-01-02T12:00:00+00:00", idle_minutes=120
        )

        self.assertEqual([row["id"] for row in rows], [idle["session_id"]])


class SweepLifespanTests(UserDatabaseFixture, unittest.TestCase):
    """Exercises the actual background-task wiring in server/app.py — the
    `lifespan` context manager, `start_sweep` gate, and `_sweep_loop` — not
    just the pure `sweep_idle_sessions` function. A stale session seeded
    before the app starts must be gone after the real loop ticks, and
    shutdown must cancel the task without raising.
    """

    def test_background_sweep_deletes_stale_session_and_shuts_down_cleanly(self):
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db, start_sweep=True)

        now = datetime.now(timezone.utc).isoformat()
        stale = (datetime.now(timezone.utc) - timedelta(minutes=121)).isoformat()
        with sqlite3.connect(self.user_db) as con:
            con.execute("PRAGMA foreign_keys = ON")
            student_id = con.execute(
                "INSERT INTO students (external_id, created_at, updated_at) VALUES (NULL, ?, ?)",
                (now, now),
            ).lastrowid
            con.execute(
                "INSERT INTO chat_sessions (student_id, token, started_at, last_active_at, status) "
                "VALUES (?, 'lifespan-stale-token', ?, ?, 'active')",
                (student_id, now, stale),
            )
            con.commit()

        remaining = None
        with patch.object(app_module, "SWEEP_INTERVAL_SECONDS", 0.05):
            with TestClient(app) as client:
                deadline = time.time() + 2
                while time.time() < deadline:
                    with sqlite3.connect(self.user_db) as con:
                        remaining = con.execute(
                            "SELECT COUNT(*) FROM chat_sessions WHERE token = 'lifespan-stale-token'"
                        ).fetchone()[0]
                    if remaining == 0:
                        break
                    time.sleep(0.05)
                self.assertIsNotNone(client.get("/health"))
        # The `with` block exiting without raising confirms shutdown
        # cancelled the loop task cleanly.

        self.assertEqual(remaining, 0)
        with sqlite3.connect(self.user_db) as con:
            students_left = con.execute(
                "SELECT COUNT(*) FROM students WHERE id = ?", (student_id,)
            ).fetchone()[0]
        self.assertEqual(students_left, 0)

    def test_start_sweep_false_leaves_a_stale_session_untouched(self):
        app = create_app(db_path=self.catalog_db, user_db_path=self.user_db, start_sweep=False)

        now = datetime.now(timezone.utc).isoformat()
        stale = (datetime.now(timezone.utc) - timedelta(minutes=121)).isoformat()
        with sqlite3.connect(self.user_db) as con:
            con.execute("PRAGMA foreign_keys = ON")
            student_id = con.execute(
                "INSERT INTO students (external_id, created_at, updated_at) VALUES (NULL, ?, ?)",
                (now, now),
            ).lastrowid
            con.execute(
                "INSERT INTO chat_sessions (student_id, token, started_at, last_active_at, status) "
                "VALUES (?, 'gated-off-token', ?, ?, 'active')",
                (student_id, now, stale),
            )
            con.commit()

        with patch.object(app_module, "SWEEP_INTERVAL_SECONDS", 0.05):
            with TestClient(app) as client:
                time.sleep(0.3)

        with sqlite3.connect(self.user_db) as con:
            remaining = con.execute(
                "SELECT COUNT(*) FROM chat_sessions WHERE token = 'gated-off-token'"
            ).fetchone()[0]
        self.assertEqual(remaining, 1)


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


class EndSessionTests(UserDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.client = TestClient(create_app(db_path=self.catalog_db, user_db_path=self.user_db))
        self.addCleanup(self.client.close)

    def test_end_deletes_only_this_sessions_profile_and_children(self):
        first = session_service.create_session(self.user_db)
        other = session_service.create_session(self.user_db)
        for row in [first, other]:
            session_store.save_profile(self.user_db, row['token'], 'First-year', ['Science'],
                                       [{'program': 'Computer Science', 'status': 'intended'}], [],
                                       datetime.now(timezone.utc).isoformat(), name='Example')
        response = self.client.delete('/sessions', headers={'X-Session-Id': first['token']})
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b'')
        self.assertIsNone(session_store.get_by_token(self.user_db, first['token']))
        self.assertIsNone(session_store.get_profile_by_token(self.user_db, first['token']))
        self.assertIsNotNone(session_store.get_profile_by_token(self.user_db, other['token']))
        with sqlite3.connect(self.user_db) as db:
            for table in ['students', 'chat_sessions', 'intake_profiles', 'profile_interests', 'profile_majors']:
                self.assertEqual(db.execute(f'SELECT count(*) FROM {table}').fetchone()[0], 1, table)
        self.assertEqual(self.client.delete('/sessions', headers={'X-Session-Id': first['token']}).status_code, 204)
        self.assertEqual(self.client.get('/intake/profile', headers={'X-Session-Id': first['token']}).status_code, 410)

    def test_end_requires_a_session_token(self):
        self.assertEqual(self.client.delete('/sessions').status_code, 410)
