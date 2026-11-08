"""Contract checks for database/init_requirements_db.py: non-destructive,
idempotent creation of requirements.db with the `curriculum` program row
and all 12 real Gettysburg Curriculum requirement_lines rows, plus the
schema's own CHECK constraint on malformed rows.
"""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from database.init_requirements_db import SEED_LINES, SEED_PROGRAM, _load_seed_data, _seed, main

REPO_ROOT = Path(__file__).resolve().parents[1]
SCHEMA_PATH = REPO_ROOT / "database" / "requirements_schema.sql"
REAL_SEED_DATA_PATH = REPO_ROOT / "database" / "requirement_seeds.json"


class InitRequirementsDbTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db_path = Path(self.directory.name) / "requirements_test.db"

    def _rows(self, sql, params=()):
        con = sqlite3.connect(self.db_path)
        try:
            con.row_factory = sqlite3.Row
            return [dict(row) for row in con.execute(sql, params)]
        finally:
            con.close()

    def test_fresh_run_creates_db_with_program_and_all_twelve_lines(self):
        # Story 4.3 added real seed rows for 73 other majors/minors to the
        # same requirement_seeds.json this loads from, so the DB now holds
        # many `programs` rows -- these assertions are scoped to the
        # `curriculum` program specifically, which is this test's actual
        # subject (the Gettysburg Curriculum's own 1 program + 12 lines).
        self.assertFalse(self.db_path.exists())
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        self.assertTrue(self.db_path.exists())
        programs = self._rows("SELECT * FROM programs WHERE program_id = 'curriculum'")
        self.assertEqual(len(programs), 1)
        self.assertEqual(programs[0]["program_id"], "curriculum")
        self.assertEqual(programs[0]["program_type"], "curriculum")

        lines = self._rows("SELECT * FROM requirement_lines WHERE program_id = 'curriculum' ORDER BY id")
        self.assertEqual(len(lines), 12)
        self.assertEqual(len(SEED_LINES), 12)
        self.assertEqual({line["id"] for line in lines}, {line["id"] for line in SEED_LINES})

        # Every curriculum line's source_url/official_text/min_count must
        # round-trip from requirement_seeds.json through _seed() into the
        # DB unchanged, not just its id.
        seed_by_id = {line["id"]: line for line in SEED_LINES}
        for line in lines:
            seed = seed_by_id[line["id"]]
            self.assertEqual(line["source_url"], seed.get("source_url"))
            self.assertEqual(line["official_text"], seed.get("official_text"))
            self.assertEqual(line["min_count"], seed.get("min_count", 1))

    def test_real_subject_range_line_round_trips_through_seed(self):
        # The only other subject_range coverage (test_migrated_table_accepts_
        # a_subject_range_row, below) inserts its row via raw SQL, bypassing
        # _seed() entirely. This exercises _seed()'s real value mapping for
        # a subject_range row loaded from the actual requirement_seeds.json,
        # not a hand-built fixture.
        seed_doc = json.loads(REAL_SEED_DATA_PATH.read_text(encoding="utf-8"))
        known_id = "english-ba:200-level-literature"
        seed_line = next(l for l in seed_doc["requirement_lines"] if l["id"] == known_id)
        self.assertEqual(seed_line["resolution_kind"], "subject_range")

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        row = self._rows(
            "SELECT * FROM requirement_lines WHERE id = ?", (known_id,)
        )[0]
        self.assertEqual(row["satisfying_subject"], seed_line["satisfying_subject"])
        self.assertEqual(row["satisfying_min_number"], seed_line["satisfying_min_number"])
        self.assertEqual(row["satisfying_max_number"], seed_line["satisfying_max_number"])
        self.assertIsNone(row["satisfying_courses"])
        self.assertIsNone(row["satisfying_attribute"])

    def test_every_line_resolution_mechanism_matches_the_spec(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        lines = {row["id"]: row for row in self._rows("SELECT * FROM requirement_lines")}

        fys = lines["curriculum:first-year-seminar"]
        self.assertEqual(fys["resolution_kind"], "subject")
        self.assertEqual(fys["satisfying_subject"], "FYS")
        self.assertIsNone(fys["satisfying_attribute"])
        self.assertIsNone(fys["satisfying_courses"])

        humanities = lines["curriculum:humanities"]
        self.assertEqual(humanities["resolution_kind"], "attribute")
        self.assertEqual(humanities["satisfying_attribute"], "GBC")
        self.assertEqual(humanities["satisfying_value"], "GHUM")

        language = lines["curriculum:non-native-language"]
        self.assertEqual(language["resolution_kind"], "same_subject")
        self.assertIsNone(language["satisfying_attribute"])
        self.assertIsNone(language["satisfying_value"])
        self.assertEqual(
            json.loads(language["satisfying_subjects"]),
            ["ARB", "CHN", "FREN", "GER", "ITAL", "JPN", "LAT", "PORT", "SPAN"],
        )
        self.assertEqual(language["min_count"], 2)

        for line in lines.values():
            if line["resolution_kind"] == "courses":
                self.assertIsInstance(json.loads(line["satisfying_courses"]), list)

    def test_second_run_is_idempotent_and_non_destructive(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        before = self._rows("SELECT * FROM requirement_lines ORDER BY id")

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        after = self._rows("SELECT * FROM requirement_lines ORDER BY id")

        self.assertEqual(before, after)
        # Scoped to `curriculum` -- see the comment in
        # test_fresh_run_creates_db_with_program_and_all_twelve_lines.
        self.assertEqual(
            len(self._rows("SELECT * FROM requirement_lines WHERE program_id = 'curriculum'")), 12,
        )
        self.assertEqual(
            len(self._rows("SELECT * FROM programs WHERE program_id = 'curriculum'")), 1,
        )

    def test_second_run_does_not_overwrite_a_hand_edited_row(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        con = sqlite3.connect(self.db_path)
        try:
            con.execute(
                "UPDATE requirement_lines SET official_text = 'Hand-edited note' "
                "WHERE id = 'curriculum:humanities'"
            )
            con.commit()
        finally:
            con.close()

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        row = self._rows(
            "SELECT official_text FROM requirement_lines WHERE id = 'curriculum:humanities'"
        )[0]
        self.assertEqual(row["official_text"], "Hand-edited note")

    def test_creates_missing_parent_directory(self):
        nested_path = Path(self.directory.name) / "nested" / "subdir" / "requirements_test.db"
        self.assertFalse(nested_path.parent.exists())

        main(db_path=nested_path, schema_path=SCHEMA_PATH)

        self.assertTrue(nested_path.exists())
        con = sqlite3.connect(nested_path)
        try:
            con.row_factory = sqlite3.Row
            # Scoped to `curriculum` -- see the comment in
            # test_fresh_run_creates_db_with_program_and_all_twelve_lines.
            count = con.execute(
                "SELECT COUNT(*) AS n FROM requirement_lines WHERE program_id = 'curriculum'"
            ).fetchone()["n"]
        finally:
            con.close()
        self.assertEqual(count, 12)

    def test_self_heals_when_a_table_is_missing(self):
        # Simulate a stale/partially-created file: only `programs` exists,
        # `requirement_lines` is missing entirely.
        con = sqlite3.connect(self.db_path)
        try:
            con.execute(
                "CREATE TABLE programs (program_id TEXT PRIMARY KEY, program_type TEXT NOT NULL, "
                "title TEXT NOT NULL, source_url TEXT)"
            )
            con.commit()
        finally:
            con.close()

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        # Scoped to `curriculum` -- see the comment in
        # test_fresh_run_creates_db_with_program_and_all_twelve_lines.
        lines = self._rows("SELECT * FROM requirement_lines WHERE program_id = 'curriculum'")
        self.assertEqual(len(lines), 12)
        self.assertEqual(
            len(self._rows("SELECT * FROM programs WHERE program_id = 'curriculum'")), 1,
        )


class LoadSeedDataTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db_path = Path(self.directory.name) / "requirements_test.db"

    def test_missing_seed_file_raises_a_clear_error(self):
        missing_path = Path(self.directory.name) / "does-not-exist.json"
        with self.assertRaises(RuntimeError) as ctx:
            _load_seed_data(missing_path)
        self.assertIn(str(missing_path), str(ctx.exception))

    def test_malformed_seed_file_raises_a_clear_error(self):
        bad_path = Path(self.directory.name) / "bad.json"
        bad_path.write_text("{not valid json", encoding="utf-8")
        with self.assertRaises(RuntimeError) as ctx:
            _load_seed_data(bad_path)
        self.assertIn(str(bad_path), str(ctx.exception))

    def test_ambiguous_programs_entry_is_excluded_from_what_seed_inserts(self):
        # An `ambiguous_programs` entry is a human-facing audit log, never
        # seeded -- confirmed here via the real _seed() insert path (not
        # just by inspecting _load_seed_data's return value), by pointing
        # the module's loaded seed data at a small fixture file with one
        # real program and one ambiguous one sharing a lookalike id.
        fixture_path = Path(self.directory.name) / "fixture_seeds.json"
        fixture_path.write_text(json.dumps({
            "programs": [
                {"program_id": "real-prog", "program_type": "major", "title": "Real Program", "source_url": "http://example.edu/real"},
            ],
            "requirement_lines": [
                {"id": "real-prog:line1", "program_id": "real-prog", "requirement_name": "Req",
                 "resolution_kind": "subject", "satisfying_subject": "FYS", "min_count": 1,
                 "official_text": "x", "source_url": "http://example.edu/real"},
            ],
            "ambiguous_programs": [
                {"code": "AMB", "program_id": "ambiguous-prog", "reason": "test fixture, not authored"},
            ],
        }), encoding="utf-8")

        programs, lines = _load_seed_data(fixture_path)
        self.assertEqual({p["program_id"] for p in programs}, {"real-prog"})
        self.assertEqual({l["program_id"] for l in lines}, {"real-prog"})

        conn = sqlite3.connect(self.db_path)
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            conn.executescript(SCHEMA_PATH.read_text())
            with patch("database.init_requirements_db._SEED_PROGRAMS", programs), \
                 patch("database.init_requirements_db._SEED_LINES", lines):
                _seed(conn)
            conn.commit()
            seeded_program_ids = {row[0] for row in conn.execute("SELECT program_id FROM programs")}
        finally:
            conn.close()
        self.assertIn("real-prog", seeded_program_ids)
        self.assertNotIn("ambiguous-prog", seeded_program_ids)


class MigrateRequirementLinesSchemaTests(unittest.TestCase):
    """Covers the full-table-rebuild migration from the old 3-kind schema
    (no satisfying_min_number/satisfying_max_number columns) to the new
    4-kind schema, run via main() against a hand-built old-shape db.
    """

    # The exact pre-this-story CREATE TABLE text -- the only place this old
    # shape needs to exist once this story ships.
    OLD_REQUIREMENT_LINES_SQL = """
        CREATE TABLE requirement_lines (
            id                      TEXT PRIMARY KEY,
            program_id              TEXT NOT NULL REFERENCES programs(program_id),
            requirement_name        TEXT NOT NULL,
            resolution_kind         TEXT NOT NULL CHECK (resolution_kind IN ('courses', 'attribute', 'subject')),
            satisfying_courses      TEXT,
            satisfying_attribute    TEXT,
            satisfying_value        TEXT,
            satisfying_subject      TEXT,
            min_count               INTEGER NOT NULL DEFAULT 1 CHECK (min_count > 0),
            official_text           TEXT,
            source_url              TEXT,
            CHECK (
                (resolution_kind = 'courses'   AND satisfying_courses IS NOT NULL AND satisfying_attribute IS NULL AND satisfying_value IS NULL AND satisfying_subject IS NULL) OR
                (resolution_kind = 'attribute' AND satisfying_courses IS NULL AND satisfying_attribute IS NOT NULL AND satisfying_value IS NOT NULL AND satisfying_subject IS NULL) OR
                (resolution_kind = 'subject'   AND satisfying_courses IS NULL AND satisfying_attribute IS NULL AND satisfying_value IS NULL AND satisfying_subject IS NOT NULL)
            )
        )
    """

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db_path = Path(self.directory.name) / "requirements_test.db"

    def _build_old_shape_db(self):
        con = sqlite3.connect(self.db_path)
        try:
            con.execute("PRAGMA foreign_keys = ON")
            con.execute(
                """CREATE TABLE programs (
                    program_id TEXT PRIMARY KEY,
                    program_type TEXT NOT NULL CHECK (program_type IN ('major', 'minor', 'curriculum')),
                    title TEXT NOT NULL,
                    source_url TEXT
                )"""
            )
            con.execute(self.OLD_REQUIREMENT_LINES_SQL)
            con.execute(
                "INSERT INTO programs (program_id, program_type, title, source_url) "
                "VALUES ('curriculum', 'curriculum', 'Gettysburg Curriculum', 'https://example.edu/checksheet')"
            )
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind, satisfying_subject, min_count)
                   VALUES ('curriculum:first-year-seminar', 'curriculum', 'First-Year Seminar', 'subject', 'FYS', 1)"""
            )
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, min_count)
                   VALUES ('curriculum:humanities', 'curriculum', 'Humanities', 'attribute', 'GBC', 'GHUM', 1)"""
            )
            con.commit()
        finally:
            con.close()

    def _rows(self, sql, params=()):
        con = sqlite3.connect(self.db_path)
        try:
            con.row_factory = sqlite3.Row
            return [dict(row) for row in con.execute(sql, params)]
        finally:
            con.close()

    def test_old_shape_rows_survive_migration_unchanged(self):
        self._build_old_shape_db()
        before = self._rows("SELECT * FROM requirement_lines ORDER BY id")
        self.assertEqual(len(before), 2)

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        after = {row["id"]: row for row in self._rows("SELECT * FROM requirement_lines ORDER BY id")}
        self.assertIn("curriculum:first-year-seminar", after)
        self.assertIn("curriculum:humanities", after)
        fys = after["curriculum:first-year-seminar"]
        self.assertEqual(fys["resolution_kind"], "subject")
        self.assertEqual(fys["satisfying_subject"], "FYS")
        self.assertIsNone(fys["satisfying_min_number"])
        self.assertIsNone(fys["satisfying_max_number"])
        humanities = after["curriculum:humanities"]
        self.assertEqual(humanities["satisfying_attribute"], "GBC")
        self.assertEqual(humanities["satisfying_value"], "GHUM")

    def test_migration_also_seeds_the_remaining_ten_lines(self):
        self._build_old_shape_db()
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        # Scoped to `curriculum` -- see the comment in
        # test_fresh_run_creates_db_with_program_and_all_twelve_lines.
        lines = self._rows("SELECT * FROM requirement_lines WHERE program_id = 'curriculum'")
        self.assertEqual(len(lines), 12)

    def test_migrated_table_accepts_a_subject_range_row(self):
        self._build_old_shape_db()
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)

        con = sqlite3.connect(self.db_path)
        try:
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_subject, satisfying_min_number, satisfying_max_number, min_count)
                   VALUES ('curriculum:200-level-eng', 'curriculum', '200-level English', 'subject_range',
                           'ENG', 210, 289, 3)"""
            )
            con.commit()
        finally:
            con.close()

        row = self._rows(
            "SELECT * FROM requirement_lines WHERE id = 'curriculum:200-level-eng'"
        )[0]
        self.assertEqual(row["satisfying_min_number"], 210)
        self.assertEqual(row["satisfying_max_number"], 289)

    def test_second_run_against_an_already_migrated_file_is_a_no_op_on_the_migration_step(self):
        self._build_old_shape_db()
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        before = self._rows("SELECT * FROM requirement_lines ORDER BY id")

        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        after = self._rows("SELECT * FROM requirement_lines ORDER BY id")

        self.assertEqual(before, after)

    def test_fresh_run_never_exercises_the_migration_path(self):
        # No existing table at all -- _ensure_schema creates the new-shape
        # table directly, so the migration helper sees it's already current.
        self.assertFalse(self.db_path.exists())
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        # Scoped to `curriculum` -- see the comment in
        # test_fresh_run_creates_db_with_program_and_all_twelve_lines.
        lines = self._rows("SELECT * FROM requirement_lines WHERE program_id = 'curriculum'")
        self.assertEqual(len(lines), 12)


class MigrateNonNativeLanguageResolutionTests(unittest.TestCase):
    """spec-4-8: the real, already-live `curriculum:non-native-language`
    row (previously `resolution_kind='attribute'`, GBC='GSL') must migrate
    in place to `same_subject` -- `_seed()`'s `INSERT OR IGNORE` alone
    would never touch an already-existing row, so this is its own
    dedicated, idempotent migration step.
    """

    # The post-spec-4-1 shape (has satisfying_min_number/max_number, not
    # yet satisfying_subjects) -- the realistic "existing db from before
    # this fix" starting point.
    POST_4_1_REQUIREMENT_LINES_SQL = """
        CREATE TABLE requirement_lines (
            id                      TEXT PRIMARY KEY,
            program_id              TEXT NOT NULL REFERENCES programs(program_id),
            requirement_name        TEXT NOT NULL,
            resolution_kind         TEXT NOT NULL CHECK (resolution_kind IN ('courses', 'attribute', 'subject', 'subject_range')),
            satisfying_courses      TEXT,
            satisfying_attribute    TEXT,
            satisfying_value        TEXT,
            satisfying_subject      TEXT,
            satisfying_min_number   INTEGER,
            satisfying_max_number   INTEGER,
            min_count               INTEGER NOT NULL DEFAULT 1 CHECK (min_count > 0),
            official_text           TEXT,
            source_url              TEXT
        )
    """

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db_path = Path(self.directory.name) / "requirements_test.db"

        con = sqlite3.connect(self.db_path)
        try:
            con.execute("PRAGMA foreign_keys = ON")
            con.execute(
                """CREATE TABLE programs (
                    program_id TEXT PRIMARY KEY,
                    program_type TEXT NOT NULL CHECK (program_type IN ('major', 'minor', 'curriculum')),
                    title TEXT NOT NULL,
                    source_url TEXT
                )"""
            )
            con.execute(self.POST_4_1_REQUIREMENT_LINES_SQL)
            con.execute(
                "INSERT INTO programs (program_id, program_type, title, source_url) "
                "VALUES ('curriculum', 'curriculum', 'Gettysburg Curriculum', 'https://example.edu/checksheet')"
            )
            con.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, min_count)
                   VALUES ('curriculum:non-native-language', 'curriculum', 'Non-Native Language',
                           'attribute', 'GBC', 'GSL', 2)"""
            )
            con.commit()
        finally:
            con.close()

    def _row(self):
        con = sqlite3.connect(self.db_path)
        try:
            con.row_factory = sqlite3.Row
            return dict(con.execute(
                "SELECT * FROM requirement_lines WHERE id = 'curriculum:non-native-language'"
            ).fetchone())
        finally:
            con.close()

    def test_old_attribute_row_migrates_to_same_subject(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        row = self._row()
        self.assertEqual(row["resolution_kind"], "same_subject")
        self.assertIsNone(row["satisfying_attribute"])
        self.assertIsNone(row["satisfying_value"])
        self.assertEqual(
            json.loads(row["satisfying_subjects"]),
            ["ARB", "CHN", "FREN", "GER", "ITAL", "JPN", "LAT", "PORT", "SPAN"],
        )
        self.assertEqual(row["min_count"], 2)

    def test_second_run_is_a_no_op(self):
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        first = self._row()
        main(db_path=self.db_path, schema_path=SCHEMA_PATH)
        second = self._row()
        self.assertEqual(first, second)

    def test_fresh_seed_already_matches_the_migrated_shape(self):
        # A brand-new db (no pre-existing row to migrate) must still end up
        # with the identical, already-fixed shape straight from
        # requirement_seeds.json -- confirms the migration and the seed
        # data don't drift apart from each other.
        fresh_path = Path(self.directory.name) / "fresh.db"
        main(db_path=fresh_path, schema_path=SCHEMA_PATH)
        con = sqlite3.connect(fresh_path)
        try:
            con.row_factory = sqlite3.Row
            row = dict(con.execute(
                "SELECT * FROM requirement_lines WHERE id = 'curriculum:non-native-language'"
            ).fetchone())
        finally:
            con.close()
        self.assertEqual(row["resolution_kind"], "same_subject")
        self.assertEqual(
            json.loads(row["satisfying_subjects"]),
            ["ARB", "CHN", "FREN", "GER", "ITAL", "JPN", "LAT", "PORT", "SPAN"],
        )


class RequirementLinesCheckConstraintTests(unittest.TestCase):
    """A malformed row (two resolution mechanisms set, or none) must fail
    loudly at the DB level -- SQLite IntegrityError, not a silent partial
    write."""

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db_path = Path(self.directory.name) / "requirements_test.db"
        self.conn = sqlite3.connect(self.db_path)
        self.addCleanup(self.conn.close)
        self.conn.executescript(SCHEMA_PATH.read_text())
        self.conn.execute(
            "INSERT INTO programs (program_id, program_type, title) VALUES ('curriculum', 'curriculum', 'x')"
        )

    def test_two_resolution_mechanisms_set_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, satisfying_subject)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'attribute', 'GBC', 'GHUM', 'FYS')"""
            )

    def test_no_resolution_mechanism_set_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'attribute')"""
            )

    def test_invalid_resolution_kind_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind, satisfying_courses)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'not-a-real-kind', '[]')"""
            )

    def test_zero_min_count_is_rejected(self):
        # A min_count=0 line would trivially evaluate `met` for everyone.
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_attribute, satisfying_value, min_count)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'attribute', 'GBC', 'GHUM', 0)"""
            )

    def test_subject_range_with_min_greater_than_max_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_subject, satisfying_min_number, satisfying_max_number)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'subject_range', 'ENG', 289, 210)"""
            )

    def test_subject_range_missing_max_number_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_subject, satisfying_min_number)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'subject_range', 'ENG', 210)"""
            )

    def test_subject_range_missing_subject_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_min_number, satisfying_max_number)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'subject_range', 210, 289)"""
            )

    def test_same_subject_missing_satisfying_subjects_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'same_subject')"""
            )

    def test_same_subject_with_an_attribute_also_set_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                """INSERT INTO requirement_lines
                   (id, program_id, requirement_name, resolution_kind,
                    satisfying_subjects, satisfying_attribute, satisfying_value)
                   VALUES ('bad:row', 'curriculum', 'Bad Row', 'same_subject', '["JPN"]', 'GBC', 'GSL')"""
            )

    def test_valid_same_subject_row_is_accepted(self):
        self.conn.execute(
            """INSERT INTO requirement_lines
               (id, program_id, requirement_name, resolution_kind, satisfying_subjects, min_count)
               VALUES ('good:row', 'curriculum', 'Good Row', 'same_subject', '["JPN", "SPAN"]', 2)"""
        )
        row = dict(zip(
            [c[0] for c in self.conn.execute("SELECT * FROM requirement_lines WHERE id='good:row'").description],
            self.conn.execute("SELECT * FROM requirement_lines WHERE id='good:row'").fetchone(),
        ))
        self.assertEqual(row["satisfying_subjects"], '["JPN", "SPAN"]')


if __name__ == "__main__":
    unittest.main()
