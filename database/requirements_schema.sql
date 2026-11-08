-- Hand-authored degree-requirements checklist (Epic 3 / AD-16).
--
-- Lives in its OWN file (requirements.db), separate from course_advising.db,
-- because build_db.py unconditionally drops and rebuilds course_advising.db
-- from the scraped catalog on every run -- that would silently destroy this
-- hand-authored, non-reproducible checklist data. Same reason user_data.db
-- was already split out from course_advising.db.
--
-- Each requirement_lines row is resolved by exactly one of five
-- mechanisms (resolution_kind): an explicit list of course codes, a
-- (attribute, value) tag match against course_advising.db's
-- course_attributes table (e.g. every course carrying the Gettysburg
-- Curriculum 'GBC'/'GHUM' tag satisfies Humanities), a subject-code
-- match (e.g. every 'FYS' course satisfies First-Year Seminar), a
-- subject plus an inclusive catalog-number range (e.g. 'ENG' 210-289,
-- for text like "three 200-level literature courses"), or several named
-- subjects where min_count must come from the SAME one of them (e.g.
-- "2 courses in sequence in the same language" -- any one of several
-- language departments is eligible, but a match from one language plus
-- a match from a different one don't combine). Resolving an
-- attribute/subject/subject_range/same_subject line against real course
-- codes is server/stores/requirement_store.py's job, via a second,
-- separate connection to course_advising.db -- never an in-SQL ATTACH.

PRAGMA foreign_keys = ON;

CREATE TABLE programs (
    program_id      TEXT PRIMARY KEY,
    program_type    TEXT NOT NULL CHECK (program_type IN ('major', 'minor', 'curriculum')),
    title           TEXT NOT NULL,
    source_url      TEXT
);

CREATE TABLE requirement_lines (
    id                      TEXT PRIMARY KEY,
    program_id              TEXT NOT NULL REFERENCES programs(program_id),
    requirement_name        TEXT NOT NULL,
    resolution_kind         TEXT NOT NULL CHECK (resolution_kind IN ('courses', 'attribute', 'subject', 'subject_range', 'same_subject')),
    satisfying_courses      TEXT,  -- JSON array of course codes; set only when resolution_kind='courses'
    satisfying_attribute    TEXT,  -- e.g. 'GBC'; set only when resolution_kind='attribute'
    satisfying_value        TEXT,  -- e.g. 'GHUM'; set only when resolution_kind='attribute'
    satisfying_subject      TEXT,  -- e.g. 'FYS'; set when resolution_kind='subject' or 'subject_range'
    satisfying_min_number   INTEGER,  -- inclusive lower catalog-number bound; set only when resolution_kind='subject_range'
    satisfying_max_number   INTEGER,  -- inclusive upper catalog-number bound; set only when resolution_kind='subject_range'
    satisfying_subjects     TEXT,  -- JSON array of subject codes, e.g. '["JPN","SPAN",...]'; set only when resolution_kind='same_subject'
    min_count               INTEGER NOT NULL DEFAULT 1 CHECK (min_count > 0),
    official_text           TEXT,
    source_url              TEXT,
    CHECK (
        (resolution_kind = 'courses'      AND satisfying_courses IS NOT NULL AND satisfying_attribute IS NULL AND satisfying_value IS NULL AND satisfying_subject IS NULL AND satisfying_min_number IS NULL AND satisfying_max_number IS NULL AND satisfying_subjects IS NULL) OR
        (resolution_kind = 'attribute'    AND satisfying_courses IS NULL AND satisfying_attribute IS NOT NULL AND satisfying_value IS NOT NULL AND satisfying_subject IS NULL AND satisfying_min_number IS NULL AND satisfying_max_number IS NULL AND satisfying_subjects IS NULL) OR
        (resolution_kind = 'subject'      AND satisfying_courses IS NULL AND satisfying_attribute IS NULL AND satisfying_value IS NULL AND satisfying_subject IS NOT NULL AND satisfying_min_number IS NULL AND satisfying_max_number IS NULL AND satisfying_subjects IS NULL) OR
        (resolution_kind = 'subject_range'AND satisfying_courses IS NULL AND satisfying_attribute IS NULL AND satisfying_value IS NULL AND satisfying_subject IS NOT NULL AND satisfying_min_number IS NOT NULL AND satisfying_max_number IS NOT NULL AND satisfying_min_number <= satisfying_max_number AND satisfying_subjects IS NULL) OR
        (resolution_kind = 'same_subject' AND satisfying_courses IS NULL AND satisfying_attribute IS NULL AND satisfying_value IS NULL AND satisfying_subject IS NULL AND satisfying_min_number IS NULL AND satisfying_max_number IS NULL AND satisfying_subjects IS NOT NULL)
    )
);
