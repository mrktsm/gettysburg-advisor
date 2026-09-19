# CS440 course advisor: PeopleSoft course data

Scrapes Gettysburg College course and section data from PeopleSoft for an AI course-advising chatbot.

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
.venv/bin/python -m scraper.validate --term 2268            # cross-check; writes validation.md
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
  - `catalog_prerequisite_text`, `catalog_corequisite_text`, `catalog_exclusion_text`: taken from the description. These can differ from what's enforced. In Fall 2026, 16 courses differ.
  - `prerequisite_course_codes`, `corequisite_course_codes`, `credit_exclusion_course_codes`: codes named in those texts, checked against the full catalog. **No AND/OR logic is modeled**, so the chatbot should read the texts.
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

## Validation

`scraper.validate` checks the scrape against sources the scraper didn't use:

- **Class Search** must list exactly the same sections, with the same times, rooms, instructors, and components.
- **Class Details** must agree on meeting times, which also tests our time parsing.
- **Course Catalog** must contain every course a prerequisite refers to.
- **Browse Classes** must have a record for every course it lists.

Items marked `error` mean the data is wrong. Items marked `review` are for a person to read. `tests/test_normalize.py` pins each parsing quirk found in real data to the course it came from.
