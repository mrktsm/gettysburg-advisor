# database/

Two separate SQLite databases for the Course Advising AI Chatbot:

- **`course_advising.db`** — the catalog: courses, sections, terms, and
  Gettysburg Curriculum tags, built from the scraped PeopleSoft data in
  `data/`.
- **`user_data.db`** — what a student tells the chatbot: intake answers,
  self-reported requirement progress, and the selections they make during a
  chat session.

They're kept in separate files because `build_db.py` drops and rebuilds
`course_advising.db` from scratch on every run (safe, since it's fully
derived from `data/`) — `user_data.db` holds data that can't be
regenerated, so it must survive a catalog rebuild untouched. References from
`user_data.db` to catalog tables are therefore **soft references**: plain
columns the application resolves at query time, not enforced foreign keys.
To join across the two, the app runs:

```sql
ATTACH 'database/course_advising.db' AS catalog;
```

## Files

| File | Purpose |
|---|---|
| `schema.sql` | Catalog table definitions. Every column has an inline comment explaining what it holds and where it came from. |
| `build_db.py` | Catalog ETL script — reads `data/catalog/` and `data/terms/<term>/`, builds `course_advising.db` from scratch. |
| `course_advising.db` | Generated catalog output. **Committed to git** — rebuilt and re-committed after each scrape (see the command below). |
| `user_schema.sql` | User/session table definitions — intake profiles, reported progress, and chat session data. |
| `init_user_db.py` | Idempotent initializer — creates `user_data.db` from `user_schema.sql` only if it doesn't already exist. **Never drops it.** |
| `user_data.db` | Generated user/session store. **Not committed to git** — see [Building the database](#building-the-database). |

## Building the database

**Catalog** (`course_advising.db`), from the repo root:

```bash
python3 database/build_db.py
```

This always rebuilds from scratch: it deletes any existing
`course_advising.db` and reloads everything from `schema.sql` + `data/`, so
it's safe to re-run after a fresh scrape. It prints a row count per table
when done, so you can sanity-check the load.

**User/session store** (`user_data.db`), from the repo root:

```bash
python3 -m database.init_user_db
```

Unlike the catalog build, this is idempotent — if `user_data.db` already
exists, the script leaves it alone and does nothing. Only run it once per
environment (it's gitignored, so each clone needs its own).

Both scripts require only Python 3's standard library (`sqlite3`, `json`,
`pathlib`) — no extra packages to install.

## Viewing it locally

Both generated `.db` files are normal SQLite databases. Easiest way to
browse them interactively: [DB Browser for SQLite](https://sqlitebrowser.org)
— open `database/course_advising.db` or `database/user_data.db` with it, and
use the "Browse Data" / "Execute SQL" tabs.

## Schema overview — `course_advising.db`

16 tables, in three groups:

**Reference** — `terms`, `subjects`, `attribute_values` (vocabulary for
Gettysburg Curriculum / gen-ed tags like `GBC` → "Gettysburg Curriculum",
`GQR` → "Quantitative Reasoning").

**Courses** (from `data/catalog/`) — `courses`, `course_attributes`,
`course_cross_listings`, `course_prerequisites`, `course_prerequisite_codes`,
`course_offerings`, `course_offering_terms_open`. A course's natural key is
`(course_id, code)`: a `code` alone isn't unique (e.g. "MATH 112" vs. "MATH
112 Honors"), and one `course_id` can have multiple `code`s (cross-listings).

**Sections** (from `data/terms/<term>/sections.json`) — `sections`,
`section_instructors`, `section_meetings`, `meeting_days`,
`section_attributes`, `section_reserved_seats`.

See the comments in `schema.sql` for what every individual column means.

```mermaid
erDiagram
    SUBJECTS ||--o{ COURSES : subject
    ATTRIBUTE_VALUES ||--o{ COURSE_ATTRIBUTES : "(attribute, value)"
    COURSES ||--o{ COURSE_ATTRIBUTES : "(course_id, code)"
    COURSES ||--o{ COURSE_CROSS_LISTINGS : "(course_id, code)"
    COURSES ||--|| COURSE_PREREQUISITES : "(course_id, code)"
    COURSES ||--o{ COURSE_PREREQUISITE_CODES : "(course_id, code)"
    COURSES ||--o{ COURSE_OFFERINGS : "(course_id, code)"
    COURSE_OFFERINGS ||--o{ COURSE_OFFERING_TERMS_OPEN : offering_id
    COURSES ||--o{ SECTIONS : "(course_id, code)"
    TERMS ||--o{ SECTIONS : term
    SECTIONS ||--o{ SECTION_INSTRUCTORS : "(term, class_number)"
    SECTIONS ||--o{ SECTION_MEETINGS : "(term, class_number)"
    SECTION_MEETINGS ||--o{ MEETING_DAYS : meeting_id
    SECTIONS ||--o{ SECTION_ATTRIBUTES : "(term, class_number)"
    SECTIONS ||--o{ SECTION_RESERVED_SEATS : "(term, class_number)"
```

## Schema overview — `user_data.db`

10 tables, in two groups:

**Intake + progress history** (persists across visits) — `students`,
`intake_profiles`, `profile_majors`, `profile_minors`, `profile_interests`,
`requirement_progress`. A student can be re-captured over time:
`intake_profiles` keeps one row per intake, so the newest row for a student
is their current profile and older rows are history. `requirement_progress`
tracks what the student self-reports as met/in-progress/not-met, for both
Gettysburg Curriculum requirements and major/minor requirements.

**Chat session** (ephemeral, per chat) — `chat_sessions`,
`session_schedule_prefs`, `session_course_feedback`,
`session_committed_sections`. Everything here cascades on
`chat_sessions` delete: schedule preferences, the course shortlist
(`not_for_me` / `interested` / `definitely_taking`), and committed
course+section picks all disappear when their session is deleted.

```mermaid
erDiagram
    STUDENTS ||--o{ INTAKE_PROFILES : student_id
    INTAKE_PROFILES ||--o{ PROFILE_MAJORS : profile_id
    INTAKE_PROFILES ||--o{ PROFILE_MINORS : profile_id
    INTAKE_PROFILES ||--o{ PROFILE_INTERESTS : profile_id
    INTAKE_PROFILES ||--o{ REQUIREMENT_PROGRESS : profile_id
    STUDENTS ||--o{ CHAT_SESSIONS : student_id
    INTAKE_PROFILES ||--o{ CHAT_SESSIONS : "profile_id (snapshot)"
    CHAT_SESSIONS ||--o{ SESSION_SCHEDULE_PREFS : session_id
    CHAT_SESSIONS ||--o{ SESSION_COURSE_FEEDBACK : session_id
    CHAT_SESSIONS ||--o{ SESSION_COMMITTED_SECTIONS : session_id
```

See the comments in `user_schema.sql` for what every individual column means.

### How the two databases connect

`user_data.db` never enforces a foreign key into `course_advising.db` —
SQLite can't do that across an `ATTACH`ed database anyway, and the two
files have independent lifecycles (see the top of this README). These
columns are soft references the application is responsible for resolving:

| `user_data.db` column | → `course_advising.db` |
|---|---|
| `chat_sessions.target_term` | `terms.term` |
| `requirement_progress.satisfied_by_code` | `courses.code` |
| `session_course_feedback.(course_id, code)` | `courses.(course_id, code)` |
| `session_committed_sections.(course_id, code)` | `courses.(course_id, code)` |
| `session_committed_sections.(term, class_number)` | `sections.(term, class_number)` |

## Known limitations

- **No major/minor/degree-requirement data.** The scrape doesn't cover
  program requirements, so there's no `programs` / `program_requirements`
  table yet. `attribute_values` (Gettysburg Curriculum tags) is the closest
  thing to gen-ed requirement data currently available. Add a separate set
  of tables once that data exists.
- **Prerequisite logic isn't structured.** PeopleSoft doesn't expose
  AND/OR logic for prerequisites — `course_prerequisites.enforced_text` is
  the authoritative free-text version, and `course_prerequisite_codes` is
  just a flattened list of every course code mentioned, with no logic
  connecting them.
- **Lab/lecture pairing is implicit.** A course with a lab component shows
  up as two separate `sections` rows (e.g. one 0-credit lab, one lecture);
  the data doesn't explicitly link which lab pairs with which lecture
  beyond shared meeting times/notes.
- **Cross-database references aren't enforced.** `user_data.db`'s soft
  references into `course_advising.db` (see above) aren't validated by
  SQLite — a stale or typo'd course code won't raise an error at insert
  time. The application layer is responsible for validating these against
  `catalog` before writing.
