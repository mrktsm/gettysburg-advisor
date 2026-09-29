-- Course Advising AI Chatbot — SQLite schema
-- Built from data/catalog (source of truth for course records) and
-- data/terms/<term> (sections + term-scoped offerings).
-- Does NOT cover major/minor/degree requirements (REQ-2.x) — no data
-- source for that exists in this repo yet. Add as a separate
-- `programs` / `program_requirements` set of tables once that data exists.
-- (Gettysburg Curriculum / gen-ed tags ARE covered — see attribute_values.)

PRAGMA foreign_keys = ON;

-- ============================================================
-- Reference tables
-- ============================================================

-- One row per academic term that has been scraped.
CREATE TABLE terms (
    term            TEXT PRIMARY KEY,   -- term code, e.g. '2268' (2 + year + 8=Fall/2=Spring/5=Summer)
    term_name       TEXT NOT NULL,      -- human-readable name, e.g. 'Fall, 2026'
    career          TEXT                -- e.g. 'UGRD' (undergraduate) -- the population scraped
);

-- Department codes, e.g. 'CS' -> 'Computer Science'. From data/catalog/subjects.json.
CREATE TABLE subjects (
    code            TEXT PRIMARY KEY,   -- department code, e.g. 'CS'
    name            TEXT NOT NULL       -- full department name, e.g. 'Computer Science'
);

-- Vocabulary for course/section attribute tags, e.g. ('GBC', 'GQR') ->
-- "Gettysburg Curriculum" / "Quantitative Reasoning". This is the closest
-- thing to gen-ed requirement data present in the scrape. Has no source
-- file of its own -- assembled during ETL from every unique (attribute,
-- value) pair seen across course records.
CREATE TABLE attribute_values (
    attribute        TEXT NOT NULL,     -- attribute category code, e.g. 'GBC', 'MIN'
    attribute_descr  TEXT,              -- category name, e.g. 'Gettysburg Curriculum'
    value            TEXT NOT NULL,     -- specific tag code within that category, e.g. 'GQR'
    value_descr      TEXT,              -- tag's full name, e.g. 'Quantitative Reasoning'
    PRIMARY KEY (attribute, value)
);

-- ============================================================
-- Courses — sourced from data/catalog/courses.json (the validated
-- superset; term-level courses.json is not ingested separately).
-- Natural key is (course_id, code): a code isn't unique alone
-- (MATH 112 vs. MATH 112 Honors), and a course_id can have multiple
-- codes (cross-listings).
-- ============================================================

-- One row per catalog listing entry: a specific (course_id, code) pairing.
CREATE TABLE courses (
    course_id               TEXT NOT NULL,  -- PeopleSoft's internal course ID, e.g. '001910'
    code                     TEXT NOT NULL,  -- subject + catalog number, e.g. 'CS 440'
    subject                  TEXT NOT NULL REFERENCES subjects(code),  -- department code, e.g. 'CS'
    catalog_number           TEXT NOT NULL,  -- number portion of the code, e.g. '440'
    title                    TEXT NOT NULL,  -- full course title
    description              TEXT,           -- catalog description paragraph; some courses have none
    credits_min              REAL,           -- minimum credits a student earns for the course
    credits_max              REAL,           -- maximum credits (usually equal to credits_min)
    grading_basis            TEXT,           -- e.g. 'Graded', 'Pass/Fail'
    components               TEXT,           -- flattened list, e.g. 'Lecture, Laboratory'
    administrative           INTEGER NOT NULL DEFAULT 0,  -- 1 = placeholder (e.g. study abroad), not a real class
    catalog_effective_date   TEXT,           -- date this catalog entry took effect
    listing_effective_date   TEXT,           -- date this specific listing (code) took effect
    PRIMARY KEY (course_id, code)
);

-- Which Gettysburg Curriculum / other attribute tags a course carries.
-- One row per tag per course.
CREATE TABLE course_attributes (
    id              INTEGER PRIMARY KEY,  -- surrogate row ID
    course_id       TEXT NOT NULL,        -- FK to courses.course_id
    code            TEXT NOT NULL,        -- FK to courses.code
    attribute       TEXT NOT NULL,        -- attribute category code, e.g. 'GBC'
    value           TEXT,                 -- specific tag code, e.g. 'GQR'
    FOREIGN KEY (course_id, code) REFERENCES courses(course_id, code) ON DELETE CASCADE,
    FOREIGN KEY (attribute, value) REFERENCES attribute_values(attribute, value)
);

-- Other (subject, code) pairs that are the same real course under a
-- different department, e.g. AFS 215 <-> CIMS 215.
CREATE TABLE course_cross_listings (
    id                  INTEGER PRIMARY KEY,  -- surrogate row ID
    course_id           TEXT NOT NULL,        -- FK to courses.course_id (the course this row is attached to)
    code                TEXT NOT NULL,        -- FK to courses.code
    cross_listed_code   TEXT NOT NULL,        -- the other department's code for the same course, e.g. 'CIMS 215'
    FOREIGN KEY (course_id, code) REFERENCES courses(course_id, code) ON DELETE CASCADE
);

-- 1:1 with course — the text fields the LLM should read directly,
-- since prerequisite logic (AND/OR) isn't structured in this data.
CREATE TABLE course_prerequisites (
    course_id                   TEXT NOT NULL,  -- FK to courses.course_id
    code                        TEXT NOT NULL,  -- FK to courses.code
    enforced_text                TEXT,          -- what PeopleSoft actually checks at enrollment; authoritative
    enforced_type                TEXT,          -- 'prerequisite' | 'corequisite' | 'credit_exclusion' | 'restriction'
    catalog_prerequisite_text    TEXT,          -- prerequisite text as written in the course catalog description
    catalog_corequisite_text     TEXT,          -- corequisite text as written in the catalog description
    catalog_exclusion_text       TEXT,          -- credit-exclusion text as written in the catalog description
    PRIMARY KEY (course_id, code),
    FOREIGN KEY (course_id, code) REFERENCES courses(course_id, code) ON DELETE CASCADE
);

-- Collapses prerequisite_course_codes / recommended_course_codes /
-- corequisite_course_codes / credit_exclusion_course_codes /
-- unresolved_course_codes into one table. No AND/OR logic -- this is just
-- every course code the prerequisite text mentions, flattened.
CREATE TABLE course_prerequisite_codes (
    id              INTEGER PRIMARY KEY,  -- surrogate row ID
    course_id       TEXT NOT NULL,        -- FK to courses.course_id (the course that has this requirement)
    code            TEXT NOT NULL,        -- FK to courses.code
    relation_type   TEXT NOT NULL CHECK (relation_type IN
                        ('prerequisite', 'recommended', 'corequisite',
                         'credit_exclusion', 'unresolved')),  -- which list this code came from
    related_code    TEXT NOT NULL,        -- the course code mentioned, e.g. 'CS 216'
    FOREIGN KEY (course_id, code) REFERENCES courses(course_id, code) ON DELETE CASCADE
);

-- A course can be offered by more than one academic unit/career; usually
-- just one row per course. Mostly useful for its terms_open child table.
CREATE TABLE course_offerings (
    id              INTEGER PRIMARY KEY,  -- surrogate row ID
    course_id       TEXT NOT NULL,        -- FK to courses.course_id
    code            TEXT NOT NULL,        -- FK to courses.code
    offer_number    INTEGER NOT NULL,     -- PeopleSoft's offering sequence number (usually 1)
    academic_group  TEXT,                 -- school/division, e.g. 'Arts & Sciences'
    career          TEXT,                 -- e.g. 'Undergraduate'
    campus          TEXT,                 -- e.g. 'Gettysburg College'
    FOREIGN KEY (course_id, code) REFERENCES courses(course_id, code) ON DELETE CASCADE
);
-- Note: academic_org dropped (duplicated subjects.name) and
-- enrollment_requirement dropped (duplicated course_prerequisites.enforced_text).

-- Which terms an offering has historically been scheduled in (back to
-- Summer 2023 -- not a full offering history). Powers "fall-only /
-- spring-only" pattern lookups for the One Academic Year Degree Plan
-- feature (REQ-10.3).
CREATE TABLE course_offering_terms_open (
    offering_id     INTEGER NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,  -- FK to course_offerings.id
    term            TEXT NOT NULL,        -- term code, e.g. '2268'; not FK'd to terms (covers terms older than what's scraped)
    PRIMARY KEY (offering_id, term)
);

-- ============================================================
-- Sections — sourced from data/terms/<term>/sections.json
-- ============================================================

-- One row per scheduled class section in a given term.
CREATE TABLE sections (
    term                        TEXT NOT NULL REFERENCES terms(term),  -- which term this section belongs to
    class_number                INTEGER NOT NULL,  -- PeopleSoft's class number, unique within a term
    course_id                   TEXT NOT NULL,     -- part of FK to courses: which course this is a section of
    course_code                 TEXT NOT NULL,     -- part of FK to courses: which course this is a section of
    section                     TEXT NOT NULL,     -- section letter, e.g. 'A'
    title                       TEXT,              -- often a truncated echo of courses.title; can differ for Topics-style courses
    topic                       TEXT,              -- specific topic for a Topics-style course; null otherwise
    component                   TEXT,              -- short component code, e.g. 'LEC', 'LAB'
    section_type                TEXT,              -- full component name, e.g. 'Lecture', 'Laboratory'
    credits                     REAL,              -- credits for THIS component (can be 0, e.g. a lab paired with a lecture)
    status                      TEXT,              -- enrollment status: 'Open' / 'Closed' / 'Wait List'
    class_status                TEXT,              -- whether the class itself is happening: 'Active' / 'Cancelled'
    enrollment_section          INTEGER,           -- 0 for a 0-credit lab taken alongside a lecture
    session                     TEXT,              -- e.g. 'Regular Academic Session'
    session_code                TEXT,              -- code for the session
    printed_in_schedule         INTEGER,           -- whether this section appears in the printed/public schedule
    capacity                    INTEGER,           -- total seats
    enrolled                    INTEGER,           -- seats currently filled
    seats_available             INTEGER,           -- capacity minus enrolled
    waitlist_capacity           INTEGER,           -- max waitlist size
    waitlist_total              INTEGER,           -- students currently waitlisted
    start_date                  TEXT,              -- section's start date
    end_date                    TEXT,              -- section's end date
    combined_section            INTEGER,           -- whether combined/cross-listed with another section
    required_components         TEXT,              -- flattened, e.g. 'Laboratory Required, Lecture Required'
    class_notes                 TEXT,              -- free-text notes, e.g. reserved-seat rules
    subject_notes               TEXT,              -- department-level notes for this section
    add_consent                 TEXT,              -- consent required to add this section, if any
    drop_consent                TEXT,              -- consent required to drop this section, if any
    enrollment_requirements     TEXT,              -- section-specific requirement text; can differ from the course's
    requirement_designation     TEXT,              -- e.g. designation code tied to a requirement
    class_attributes_text       TEXT,              -- human-readable summary of this section's attribute tags
    grading_basis               TEXT,              -- specific grading option, e.g. 'A through F Grading'
    instruction_mode            TEXT,              -- e.g. in-person / online, when set
    textbooks                   TEXT,              -- textbook info, often placeholder text
    PRIMARY KEY (term, class_number),
    FOREIGN KEY (course_id, course_code) REFERENCES courses(course_id, code)
);

-- Instructor(s) teaching a section. Empty in source = "To Be Announced".
CREATE TABLE section_instructors (
    id                INTEGER PRIMARY KEY,  -- surrogate row ID
    term              TEXT NOT NULL,        -- FK to sections.term
    class_number      INTEGER NOT NULL,     -- FK to sections.class_number
    instructor_name   TEXT NOT NULL,        -- instructor's name
    FOREIGN KEY (term, class_number) REFERENCES sections(term, class_number) ON DELETE CASCADE
);

-- One row per recurring meeting pattern for a section (usually one, but a
-- section can meet in more than one pattern, e.g. lecture + discussion).
CREATE TABLE section_meetings (
    id              INTEGER PRIMARY KEY,  -- surrogate row ID
    term            TEXT NOT NULL,        -- FK to sections.term
    class_number    INTEGER NOT NULL,     -- FK to sections.class_number
    tba             INTEGER NOT NULL DEFAULT 0,  -- 1 = days/times not yet set
    start_time      TEXT,                 -- meeting start time, 24h format, e.g. '13:10'
    end_time        TEXT,                 -- meeting end time, 24h format
    building_code   TEXT,                 -- short building code, e.g. 'WEID'
    room            TEXT,                 -- room number
    location        TEXT,                 -- full human-readable location, e.g. 'Weidensall Hall 110'
    instructor      TEXT,                 -- instructor for this specific meeting (can differ from section_instructors)
    start_date      TEXT,                 -- date this meeting pattern begins
    end_date        TEXT,                 -- date this meeting pattern ends
    FOREIGN KEY (term, class_number) REFERENCES sections(term, class_number) ON DELETE CASCADE
);
-- Note: facility_id dropped (was just building_code + room concatenated).

-- Needed for schedule-conflict detection (REQ-8.2): a meeting can recur
-- on multiple days, each of which must be checked separately.
CREATE TABLE meeting_days (
    meeting_id      INTEGER NOT NULL REFERENCES section_meetings(id) ON DELETE CASCADE,  -- FK to section_meetings.id
    day             TEXT NOT NULL,        -- day of week, e.g. 'Mon', 'Tue'
    PRIMARY KEY (meeting_id, day)
);

-- Attribute tags at the section level (no description text in the source
-- data, unlike course_attributes -- may substantially overlap with the
-- course's own tags).
CREATE TABLE section_attributes (
    id              INTEGER PRIMARY KEY,  -- surrogate row ID
    term            TEXT NOT NULL,        -- FK to sections.term
    class_number    INTEGER NOT NULL,     -- FK to sections.class_number
    attribute       TEXT NOT NULL,        -- attribute category code
    value           TEXT,                 -- specific tag code
    FOREIGN KEY (term, class_number) REFERENCES sections(term, class_number) ON DELETE CASCADE
);

-- Seats set aside for a specific student group (e.g. class year) within a section.
CREATE TABLE section_reserved_seats (
    id              INTEGER PRIMARY KEY,  -- surrogate row ID
    term            TEXT NOT NULL,        -- FK to sections.term
    class_number    INTEGER NOT NULL,     -- FK to sections.class_number
    group_name      TEXT NOT NULL,        -- who the seats are reserved for, e.g. 'First Year Only'
    capacity        INTEGER,              -- seats reserved for this group
    enrolled        INTEGER,              -- how many of those reserved seats are filled
    FOREIGN KEY (term, class_number) REFERENCES sections(term, class_number) ON DELETE CASCADE
);
