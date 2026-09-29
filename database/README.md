# database/

SQLite database for the Course Advising AI Chatbot, built from the scraped
Gettysburg College PeopleSoft data in `data/`.

## Files

| File | Purpose |
|---|---|
| `schema.sql` | Table definitions. Every column has an inline comment explaining what it holds and where it came from. |
| `build_db.py` | ETL script — reads `data/catalog/` and `data/terms/<term>/`, builds `course_advising.db` from scratch. |
| `course_advising.db` | Generated output. **Not committed to git** (see `.gitignore`) — rebuild it locally with the command below. |

## Building the database

From the repo root:

```bash
python3 database/build_db.py
```

This always rebuilds from scratch: it deletes any existing
`course_advising.db` and reloads everything from `schema.sql` + `data/`, so
it's safe to re-run after a fresh scrape. It prints a row count per table
when done, so you can sanity-check the load.

Requires only Python 3's standard library (`sqlite3`, `json`, `pathlib`) —
no extra packages to install.

## Viewing it locally

The generated `.db` file is a normal SQLite database. Easiest way to browse
it interactively: [DB Browser for SQLite](https://sqlitebrowser.org) — open
`database/course_advising.db` with it, and use the "Browse Data" / "Execute
SQL" tabs.

## Schema overview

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
