-- User/session database — stores student intake, reported progress, and
-- in-chat selections. Lives in a SEPARATE file (user_data.db) from
-- course_advising.db because build_db.py drops/rebuilds that file on every
-- run. References to catalog tables (courses, sections, terms,
-- attribute_values) are therefore soft references, not enforced foreign
-- keys — the app resolves them via `ATTACH 'database/course_advising.db' AS catalog;`.

PRAGMA foreign_keys = ON;

-- ============================================================
-- Group 1 — intake + progress history (persists across visits)
-- ============================================================

CREATE TABLE students (
    id              INTEGER PRIMARY KEY,
    external_id     TEXT UNIQUE,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);

-- One row per intake capture; newest row for a student = current profile,
-- older rows = history.
CREATE TABLE intake_profiles (
    id              INTEGER PRIMARY KEY,
    student_id      INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    name            TEXT,  -- optional, free-typed; collected once at intake, never edited via the My Profile panel
    class_year      TEXT CHECK (class_year IN ('Incoming Student', 'First-year', 'Sophomore', 'Junior', 'Senior', 'Other')),
    captured_at     TEXT NOT NULL
);

CREATE TABLE profile_majors (
    id              INTEGER PRIMARY KEY,
    profile_id      INTEGER NOT NULL REFERENCES intake_profiles(id) ON DELETE CASCADE,
    program         TEXT NOT NULL,       -- soft ref: program name/code
    status          TEXT NOT NULL CHECK (status IN ('declared', 'intended')),
    UNIQUE (profile_id, program)
);

CREATE TABLE profile_minors (
    id              INTEGER PRIMARY KEY,
    profile_id      INTEGER NOT NULL REFERENCES intake_profiles(id) ON DELETE CASCADE,
    program         TEXT NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('declared', 'intended')),
    UNIQUE (profile_id, program)
);

CREATE TABLE profile_interests (
    profile_id      INTEGER NOT NULL REFERENCES intake_profiles(id) ON DELETE CASCADE,
    interest        TEXT NOT NULL,
    PRIMARY KEY (profile_id, interest)
);

CREATE TABLE profile_courses (
    id              INTEGER PRIMARY KEY,
    profile_id      INTEGER NOT NULL REFERENCES intake_profiles(id) ON DELETE CASCADE,
    course_id       TEXT NOT NULL,  -- soft ref: catalog courses.course_id
    code            TEXT NOT NULL,  -- soft ref: catalog courses.code
    status          TEXT NOT NULL CHECK (status IN ('completed', 'current')),
    UNIQUE (profile_id, course_id, code)
);

CREATE TABLE requirement_progress (
    id                      INTEGER PRIMARY KEY,
    profile_id              INTEGER NOT NULL REFERENCES intake_profiles(id) ON DELETE CASCADE,
    requirement_category    TEXT NOT NULL CHECK (requirement_category IN ('gettysburg_curriculum', 'major', 'minor')),
    program                 TEXT NOT NULL DEFAULT '',  -- empty for gen-ed
    requirement_code        TEXT,  -- for gen-ed this equals catalog attribute_values.value
    requirement_descr       TEXT,
    status                  TEXT NOT NULL DEFAULT 'met' CHECK (status IN ('met', 'in_progress', 'not_met')),
    satisfied_by_code       TEXT,  -- soft ref: catalog course code that satisfied this
    UNIQUE (profile_id, requirement_category, program, requirement_code)
);

-- ============================================================
-- Group 2 — chat session (ephemeral, per chat; all cascade on session delete)
-- ============================================================

CREATE TABLE chat_sessions (
    id              INTEGER PRIMARY KEY,
    student_id      INTEGER NOT NULL REFERENCES students(id),
    profile_id      INTEGER REFERENCES intake_profiles(id),  -- intake snapshot this chat uses
    target_term     TEXT,     -- soft ref: catalog terms.term
    target_load     INTEGER,
    primary_intent  TEXT CHECK (primary_intent IS NULL OR primary_intent IN
                        ('find_courses', 'check_course', 'see_requirements',
                         'build_schedule', 'general_questions')),
    token           TEXT UNIQUE NOT NULL,  -- unguessable client-facing session id (secrets.token_urlsafe)
    started_at      TEXT NOT NULL,
    last_active_at  TEXT NOT NULL,         -- bumped on every request that validates the token
    ended_at        TEXT,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended'))
);

CREATE TABLE session_schedule_prefs (
    session_id      INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    preference      TEXT NOT NULL,
    PRIMARY KEY (session_id, preference)
);

-- The shortlist.
CREATE TABLE session_course_feedback (
    id              INTEGER PRIMARY KEY,
    session_id      INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    course_id       TEXT NOT NULL,  -- soft ref: catalog courses.course_id
    code            TEXT NOT NULL,  -- soft ref: catalog courses.code
    feedback        TEXT NOT NULL CHECK (feedback IN ('not_for_me', 'interested', 'definitely_taking')),
    updated_at      TEXT NOT NULL,
    UNIQUE (session_id, course_id, code)
);

-- Committed course + chosen section.
CREATE TABLE session_committed_sections (
    id              INTEGER PRIMARY KEY,
    session_id      INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    course_id       TEXT NOT NULL,  -- soft ref: catalog courses.course_id
    code            TEXT NOT NULL,  -- soft ref: catalog courses.code
    term            TEXT NOT NULL,  -- soft ref: catalog sections.term
    class_number    INTEGER NOT NULL,  -- soft ref: catalog sections.class_number, keyed with term
    added_at        TEXT NOT NULL,
    UNIQUE (session_id, course_id, code)
);

-- ============================================================
-- Indexes
-- ============================================================

CREATE INDEX idx_intake_profiles_student ON intake_profiles(student_id, captured_at);
CREATE INDEX idx_requirement_progress_lookup ON requirement_progress(requirement_category, requirement_code);
CREATE INDEX idx_chat_sessions_student ON chat_sessions(student_id);
CREATE INDEX idx_session_course_feedback_course ON session_course_feedback(course_id, code);