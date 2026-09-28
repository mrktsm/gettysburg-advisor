# Scraper: PeopleSoft course data

Scrapes Gettysburg College course and section data from PeopleSoft into `data/`.

All commands below run from the **repository root**, not from this folder.

The data comes from the JSON endpoints behind PeopleSoft's Browse Classes page, not from rendered HTML. Those pages run on HighPoint Campus Experience, a vendor layer over PeopleSoft.

## Setup

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv/bin/python -m scraper.auth       # opens Chrome; log in with your Gettysburg Microsoft account
```

`scraper.auth` saves your session to `.auth/peoplesoft_state.json`. That file acts like your login, and it's gitignored. PeopleSoft ends idle sessions after 30 minutes. If a run says the session expired, run `scraper.auth` again and re-run the scrape; it continues from the cache.

## Usage

```sh
.venv/bin/python -m scraper.scrape --list-terms
.venv/bin/python -m scraper.scrape --term 2268              # Fall 2026: ~1,500 requests, ~20 min
.venv/bin/python -m scraper.scrape --term 2268 --subject CS # one department → data/samples/
.venv/bin/python -m scraper.catalog                         # full course catalog: ~2,100 courses, ~25 min
.venv/bin/python -m scraper.validate --term 2268            # cross-check; writes validation.md
.venv/bin/python -m scraper.validate --catalog
.venv/bin/python -m pytest -q tests
```

Term codes: `2` + two-digit year + `2` (Spring), `5` (Summer), or `8` (Fall). For example, 2268 is Fall 2026 and 2272 is Spring 2027.

Every raw response is cached in `data/raw/`, so re-running only re-normalizes. Use `--refresh` to re-download, for example to get current seat counts. Requests are spaced 0.75 s apart.

## Output: `data/terms/<term>/`

| File | Contents |
|---|---|
| `courses.json` | One record per course offered in the term |
| `sections.json` | One record per class section |
| `subjects.json` | Subject codes and names for the term |
| `meta.json` | When the data was scraped, counts, and options used |
| `validation.md` / `.json` | Validator results |

### Course

A course code isn't unique on its own. MATH 112 is both "Calculus II" and "Calculus II (Honors)", so use `(course_id, code)` to identify a course.

- `code`, `course_id`, `subject`, `catalog_number`, `title`, `description`
- `credits_min`, `credits_max`, `grading_basis`, `components`
- `attributes`: for example Gettysburg Curriculum `GQR` (Quantitative Reasoning)
- `cross_listings`, `offerings[]`: each offering has its own `enrollment_requirement` and `terms_open`, the terms it was scheduled
- `section_class_numbers`: links to `sections.json`
- `administrative`: true for placeholders such as WW 104 "Off-Campus" (study abroad), which aren't real classes
- `prerequisites`:
  - `enforced_text`: what PeopleSoft checks at enrollment. Treat it as authoritative.
  - `enforced_type`: `prerequisite`, `corequisite`, `credit_exclusion`, or `restriction` (class standing, major, or placement)
  - `catalog_prerequisite_text`, `catalog_corequisite_text`, `catalog_exclusion_text`: taken from the description. These can differ from what's enforced (see [Known limitations](#known-limitations)).
  - `prerequisite_course_codes`, `corequisite_course_codes`, `credit_exclusion_course_codes`: codes named in those texts, checked against the full catalog. **No AND/OR logic is modeled**, so the chatbot should read the texts.
  - `recommended_course_codes`: from "… recommended" clauses, for example "ECON 350 recommended" on ECON 302. These are not required.
  - `unresolved_course_codes`: codes the text names that aren't in the current catalog. These are usually retired courses, such as ECON 101.

### Section

- `term`, `class_number`, `course_code`, `course_id`, `section`, `title`, `topic`
- `credits`: per component. A course's credit can sit on its lab: ES 302's lecture shows 0 and its lab shows 1. Use the course's `credits_min`/`max` for what a student earns.
- `component` (LEC, LAB, …), `enrollment_section`: false for 0-credit labs, which you take alongside a lecture. PeopleSoft doesn't expose which lab pairs with which lecture outside the enrollment cart.
- `status` (Open, Closed, Wait List), `class_status` (Active, Cancelled, …)
- `capacity`, `enrolled`, `seats_available`, `waitlist_capacity`, `waitlist_total`, `reserved_seats`
- `instructors`: empty means "To Be Announced"
- `meetings[]`: `days`, `start_time` and `end_time` in 24-hour format, `location`, `building_code`, `room`, and `tba`, which is true when the days or times aren't set yet. Known days are kept.
- `session`, `start_date`, `end_date`, `attributes`
- `details` (from the Class Details page):
  - `required_components`: for example "Laboratory Required, Lecture Required"
  - `class_notes`: reserved seats, waitlist rules
  - `add_consent`
  - `enrollment_requirements`: can differ from the course's
  - `textbooks`

## Output: `data/catalog/`

`python -m scraper.catalog` fetches every undergraduate course in the course catalog, including courses not offered in any scraped term, such as CS 301. Prerequisites often point to courses like that.

`courses.json` has 2,262 records, one per catalog listing entry across 65 subjects. It uses the same course record as the term data, minus `section_class_numbers`, plus `listing_effective_date`.

A cross-listed course gets one record per subject; for example, SOC 245 and ANTH 245 are the same course ID. The validator checks that:
- every course in the term data matches its catalog record exactly
- each course's `terms_open` agrees with the terms it actually has sections in

## Program requirements (`data/programs/`)

`python -m scraper.programs --majors` pulls degree requirements for every major.

PeopleSoft has no "here are the requirements for major X" endpoint — the advisement engine only
renders requirements *evaluated against a student record*. So the scraper drives the **What-If**
report (which runs that engine against any program), then strips the personal overlay and keeps
the template. Notes:

- Each run **writes an academic-advisement record to your account**. Reports are cached in
  `data/raw/whatif/` and never re-requested; `--refresh` forces new ones. Tell your advisor
  before doing this in bulk.
- The engine evaluates exactly **three programs per run**, so plans are batched in threes and
  short batches are padded.
- `programs.json` lists all 90 plans (majors, minors, concentrations, degrees) — pure reference data.
- Each `<program>.json` holds the requirement lines: the rule text, the requirement/line ids, and
  any course codes named in the text (resolved against the course catalog).

**What this does not give you:** the explicit list of courses that satisfies each requirement.
PeopleSoft's `DegreeProgressCrs` looks like that list but is actually the *student's own* courses
mapped to requirement lines (75 of 85 rows carried a grade), so it is personal data and is not
used. Of 189 requirement lines across 44 majors, 63 name course codes in their text and 126 are
prose only — "Economics Core Courses" doesn't say which courses those are. Filling that gap needs
either the public catalog site or hand-authoring. See [Known limitations](#known-limitations).

## Known limitations

These are known gaps in the data. The chatbot, and anyone building tools on this data, should take them into account.

**Prerequisites**
- **No AND/OR logic.** The `*_course_codes` lists are the courses a rule *mentions*. "CS 111 or CS 107 … and Math 111" becomes a flat list. Negations are included too: CS 440's list contains CS 301 because its rule says "other than CS 301". Conditions like "one of", minimum grades ("C- or better"), "may be taken concurrently", and "or higher" exist only in the text fields. The chatbot must read `enforced_text` and the catalog text for the actual rule.
- **Enforced and catalog rules can disagree** (16 Fall courses, 18 Spring, 59 across the whole catalog). For example, POL 301 enforces POL 101 and 224, while the catalog says POL 101. `enforced_text` is what registration checks. Individual sections can also carry their own requirement (`details.enrollment_requirements`), which can be looser or stricter than the course's (6 Fall sections, 4 Spring).
- **Requirements written only as prose are not extracted.** Sentences like "Open to first-year students only", placement-exam rules, and major restrictions stay in `description` (19 Fall courses, 21 Spring, 55 across the catalog).
- **Retired and renamed courses.** Codes not in the current catalog go to `unresolved_course_codes`, for example ECON 101 and SOC 296 (63 references across the catalog). Renamed subjects are mapped by a short hand-made list, `SUBJECT_FAMILIES`/`SUBJECT_ALIASES` in `normalize.py`:
  - MUSIC → MUS_CLAS/MUS_ENS, HES → HS, WS → WGS, VAS → ARTS
  - "PHYS" → PHY
  - "German", "Italian", "Calculus"

  A future rename won't be caught automatically. It will show up as `prereq_course_not_in_catalog` in the validation report.
- **Bare numbers take the course's own subject.** "101, 102" in POL 215 is read as POL 101 and POL 102. This is the catalog's convention, and the validator lists every case as `number_assumed_own_subject`.

**Sections and schedules**
- **Lab/lecture pairing is unknown.** PeopleSoft only shows which lab goes with which lecture inside the enrollment cart, and the scraper deliberately stays out of it. Available: `details.required_components` (for example "Laboratory Required, Lecture Required") and `enrollment_section: false` on labs.
- **Section credits are per component.** ES 302's lecture shows 0 credits and its lab shows 1. Use the course's `credits_min`/`max` for what a student earns.
- **Seats and waitlists are a snapshot** from `meta.json`'s `scraped_at` and change constantly. Re-scrape with `--refresh` before relying on them.
- **Future terms are incomplete.** Spring 2027 has 92 sections with no instructor yet and some meeting times still TBA. Sections can be added or cancelled before the term.
- **Truncated text from PeopleSoft.** Topic titles are cut at 50 characters. Room names are cut at 30 characters, and we trim them at the room number, so "Glatfelter Hall 201 Computer L" becomes "Glatfelter Hall 201". Instructor emails are blank.

**Coverage**
- **Undergraduate courses only** (`--career UGRD`).
- **Course codes aren't unique.** MATH 112 is two courses (regular and Honors). Use `(course_id, code)`.
- **Administrative placeholders** like WW 104 "Off-Campus" (study abroad) are included, with `administrative: true`.
- **`terms_open` only covers terms PeopleSoft still lists**, back to Summer 2023. It isn't a full offering history. PeopleSoft's catalog `has_open_terms` flag is deliberately not included: it's True for 449 courses offered in neither Fall 2026 nor Spring 2027, and False for 63 that are offered.
- **Some courses have no description in PeopleSoft**: 65 of the 2,262 catalog courses, mostly topics courses such as CS 391 and COMM 250.
- **No degree or major requirements.** Degree Progress in PeopleSoft is per student, and major requirements would need a separate source.
- **Data is only as fresh as the last scrape.** Scraping needs a Gettysburg login, and PeopleSoft ends sessions after 30 minutes idle.

## Validation

`scraper.validate` checks the scrape against sources the scraper didn't use:

- **Class Search** must list exactly the same sections, with the same times, rooms, instructors, and components.
- **Class Details** must agree on meeting times, which also tests our time parsing.
- **Course Catalog** must contain every course a prerequisite refers to.
- **Catalog vs. terms**: each term's course records must match the catalog's, and `terms_open` must match the terms a course has sections in.
- **Browse Classes** must have a record for every course it lists.

Items marked `error` mean the data is wrong. Items marked `review` are for a person to read. `tests/test_normalize.py` pins each parsing quirk found in real data to the course it came from.

**Program requirements**
- **Requirement lines are often prose only.** 126 of 189 lines across 44 majors name no course codes ("Economics Core Courses", "three 300-level courses"). The rule text is authoritative and complete as *text*; turning it into a checkable list needs the catalog site or hand-authoring.
- **Templates are evaluated at one catalog year** (`requirement_term` in each file). A student on a different catalog year may have different requirements.
- **Two plans returned nothing** (JPN, LAT) — their requirements may not be defined for that requirement term.
- **Minors and concentrations are not scraped yet**, only the 44 majors; `programs.json` lists all 90 plans.

## Catalog requirement prose (`data/programs/*.json` -> `catalog`)

`python -m scraper.catalog_site` adds the department pages on gettysburg.edu to each program
template. PeopleSoft gives authoritative structure but never names the courses behind a line;
the department pages do. The two are kept side by side, the same way course prerequisites keep
`enforced_text` and `catalog_text`:

- What-If: `"Economics Core Courses"`
- Catalog: `"Economics 103 and 104 / Economics 241, 243, 245 and 249 / Economics 350"`

Public pages, no login, cached in `data/raw/catalog_site/` and fetched a second apart. Pages are
found from the sitemap, then probed at the usual paths; a page is only used if it reads like
requirements. **32 of 44 majors matched.** The rest have no standard requirements page
(Philosophy publishes only a curriculum page, Music lives under the Conservatory, and tracks
like Spanish Linguistics have no page of their own) and need hand-authoring.
