# Knowledge preparation

For regeneration, validation, and recovery procedures, see
[Knowledge base management](../docs/knowledge-base-management.md).

Prepared text for local search. The prepare scripts do not modify SQLite.
`embed_knowledge.py` turns selected passages into local Nomic vectors.
`index_knowledge.py` stores domain passages in local Chroma and searches them
from the terminal.

See the [RAG chat pipeline](rag-pipeline.md): chat uses one `search_knowledge`
tool that embeds the question once and searches all domain collections.

## Layout

| Path | What it holds |
|---|---|
| `sources/` | Committed readable extracts for programs, curriculum, advising, and concepts |
| `cache/` | Gitignored raw fetch cache (`--fetch`) |
| `passages/courses/` | Course description JSONL and extraction reports |
| `passages/programs/` | Program child chunks, parent sections, and extraction reports |
| `passages/general-curriculum/` | Checksheet, degree requirements, and advising JSONL files |
| `passages/concepts/` | Wikipedia concept passages |
| `embeddings/<domain>/` | Local Nomic embedding dumps |
| `vector-database/<domain>/chroma/` | Chroma stores for `programs`, `courses`, `general-curriculum`, and `concepts` |
| `experiments/` | Gitignored named chunking experiments |

## Generate

Run from the repository root with Python 3 (standard library only):

| Command (`python3 scripts/…`) | Output |
|---|---|
| `prepare_course_knowledge.py` | `passages/courses/courses.jsonl`, `passages/courses/reports/course-extraction-report.json` |
| `prepare_checksheet_knowledge.py` | `passages/general-curriculum/checksheet.jsonl` |
| `prepare_degree_requirements_knowledge.py` | `passages/general-curriculum/degree-requirements.jsonl` |
| `prepare_advising_knowledge.py` | `passages/general-curriculum/advising.jsonl`, `reports/advising-preprocessing.json` |
| `prepare_program_knowledge.py` | `passages/programs/programs.jsonl`, `passages/programs/programs-parents.jsonl`, `passages/programs/reports/programs-extraction-report.json` |
| `prepare_concept_knowledge.py` | `passages/concepts/concepts.jsonl` |

Website scripts use saved sources offline. Add `--fetch` to refresh the raw
cache and rewrite readable extracts. Sources keep text, URL, timestamp, and
response hash.

### Program preparation

```sh
python3 scripts/prepare_program_knowledge.py
# Try different settings without replacing the default export:
python3 scripts/prepare_program_knowledge.py \
  --window-words 350 --overlap-words 60 --experiment section-350-60
# Refresh the public website sources:
python3 scripts/prepare_program_knowledge.py --fetch
```

The default `--strategy section` keeps labeled degree, minor, and cohort sections
separate. Short sections stay whole; longer sections use at most 250 words with
40 words of overlap, preferring line endings. Use `--strategy window` for a
whole-document baseline. Named experiments save under `experiments/NAME/`.

Readable sources live in `sources/program-curricula/`. Embed only
`passages/programs/programs.jsonl` (child chunks). Keep `programs-parents.jsonl`
separately for parent lookup. Do not index parents or experiment exports with
the default embed/Chroma scripts.

The current website export covers 56 listings and seven linked detail pages.
Saved October 25, 2026 sources produce 308 chunks and 215 complete parents with
the default settings. See `passages/programs/reports/programs-extraction-report.json`
after a prepare run.

Records retain explicit cohort wording but remain `needs_review` unless confirmed.
Health Professions Advising provides guidance only; Pre-law's curriculum tab can
be empty. An empty tab does not establish that no requirements exist.

## Records and applicability

Each JSONL record has `id`, `text`, and flat `metadata` for identity, source,
section, content hash, and applicability. Course identity is `(course_id, code)`.
The program export defaults to requirement sections, with overlapping windows
inside long sections. It retains degree/minor/cohort headings and complete parent
sections for retrieval expansion.

- Checksheet: Fall 2025 entrants onward, based on user confirmation.
- Degree requirements: 17 heading-based passages, preserving the two separate
  curriculum introductions and splitting the pre-Fall 2025 marker out of
  Guidelines. Explicit legacy sections have `entry_term_before: Fall 2025`.
  Newer curriculum sections have inferred Fall 2025-onward applicability and
  remain `needs_review`; general degree policies keep the cohort unspecified.
  Credit, GPA, residency, major/minor exceptions, and curriculum restrictions
  stay with their source sections. Exact repeated blocks within a section are
  removed; complementary explanations across the two sources are retained.
- Program passages use website text only. `needs_review` means applicability
  is unresolved.

## Course coverage and indexing

The current catalog has 63 non-administrative listings missing descriptions in
both SQLite and source JSON. The export contains 2,197 descriptions, 39 labeled
title-only records, and six term/section-specific topics. Twenty-two listings and
two administrative placeholders remain excluded; see the extraction report.
COMM 250/350 have section topics; CS 391 has sections but no topic/description.
Missing search results do not establish that a course is unavailable or retired.
Titles/topics do not establish detailed content, eligibility, or live availability.

Remove stale source records during re-indexing; upsert alone does not remove
obsolete IDs.

## Embed and search

Prepare each domain first, then embed with an optional domain argument
(`programs` is the default):

```sh
.venv/bin/python -m pip install -r requirements-dev.txt

# Prepare the passages
.venv/bin/python scripts/prepare_program_knowledge.py
.venv/bin/python scripts/prepare_course_knowledge.py
.venv/bin/python scripts/prepare_checksheet_knowledge.py
.venv/bin/python scripts/prepare_degree_requirements_knowledge.py
.venv/bin/python scripts/prepare_advising_knowledge.py
.venv/bin/python scripts/prepare_concept_knowledge.py

# Generate embeddings
.venv/bin/python scripts/embed_knowledge.py programs
.venv/bin/python scripts/embed_knowledge.py courses
.venv/bin/python scripts/embed_knowledge.py general-curriculum
.venv/bin/python scripts/embed_knowledge.py concepts

# Index the passages in Chroma
.venv/bin/python scripts/index_knowledge.py programs
.venv/bin/python scripts/index_knowledge.py courses
.venv/bin/python scripts/index_knowledge.py general-curriculum
.venv/bin/python scripts/index_knowledge.py concepts

# Example searches
.venv/bin/python scripts/index_knowledge.py "What does the CS minor leave out?"
.venv/bin/python scripts/index_knowledge.py courses "intro to data structures"
.venv/bin/python scripts/index_knowledge.py concepts "What is a binary search tree?"
```

Prefer the root `requirements-dev.txt` (includes Nomic and Chroma).
`knowledge/requirements.txt` alone still works if you only need the knowledge packages.

`embed_knowledge.py` writes one `id` and vector per passage under
`embeddings/<domain>/embeddings.jsonl`:

| Domain | Passage file | Embedding dump |
|---|---|---|
| `programs` (default) | `passages/programs/programs.jsonl` | `embeddings/programs/embeddings.jsonl` |
| `courses` | `passages/courses/courses.jsonl` | `embeddings/courses/embeddings.jsonl` |
| `general-curriculum` | `passages/general-curriculum/checksheet.jsonl` + `degree-requirements.jsonl` + `advising.jsonl` | `embeddings/general-curriculum/embeddings.jsonl` |
| `concepts` | `passages/concepts/concepts.jsonl` | `embeddings/concepts/embeddings.jsonl` |

Parents, experiment exports, and other domains stay out of each run. Passages
use Nomic's `search_document` task. A question uses `search_query`. No API key.
General-curriculum requires all three prepared files. Its checklist and detailed
policy passages retain their own source URLs and applicability metadata.

`index_knowledge.py` indexes each domain into `vector-database/<domain>/chroma/`
with a collection named after the domain (`programs`, `courses`,
`general-curriculum`, or `concepts`). If `embeddings/<domain>/embeddings.jsonl` exists, those vectors are reused and Nomic is skipped; if the file is missing, it embeds with
Nomic at index time. If the dump exists but is missing passage ids, indexing
fails and asks you to re-run `embed_knowledge`. After passage text changes,
re-run embed (or delete the dump) before indexing for fresh vectors. Stale ids
are dropped from the collection. A bare question on the command line embeds once
and searches all domains (same merge as chat). Prefix with a domain name to
scope one collection. Program hits are expanded to unique parent sections from
`programs-parents.jsonl` (via `parent_id`) before return; courses and
checksheet passages stay as retrieved. Chat uses `search_knowledge` the same
way. SQLite is unchanged.

## Test

```sh
python3 -m unittest discover -s tests -p 'test_*knowledge.py'
```

## Advising and exam-credit sources

`prepare_advising_knowledge.py` loads four readable sources from
`sources/advising/` and emits 94 passages. Use `--fetch` to refresh from the
public pages; `--from-cache` extracts HTML already in `cache/advising/`.
Degree Requirements uses its existing preparer and canonical source, avoiding
a second ingestion of the same page. Generate all three general-curriculum
exports before embedding and indexing. The resulting collection has 116 records:
five checksheet, 17 degree requirements, and 94 advising/exam-credit passages.

Each AP/IB table row retains its column labels and the page's score policy.
The 35 AP rows and 16 IB rows remain distinct, including both Music Theory
equivalencies and language/major-credit caveats. Do not infer that the two
Music Theory rows award two credits. Exam sources retain Modes of Inquiry
terminology without assuming applicability to the newer curriculum.

Every first-year guide passage identifies the Class of 2030. Dates and advisor
contacts are source-time guidance, not live availability; the source's July
14/15 differences are retained. Departmental links are preserved, but linked
pages are not recursively fetched. Existing program-specific recommendations
remain in the program collection.

`audit_advising_knowledge.py --output knowledge/reports/advising-audit.json`
opens SQLite read-only and checks IDs, repeated content, and source coverage.
The baseline reports include three identical course-description pairs with
distinct catalog course IDs; these are preserved. No duplicate IDs or repeated
content were found in the baseline general-curriculum/program collections.
Generated passages and vector dumps remain gitignored; readable sources,
reports, and the built Chroma database are committed. Rebuild with:

```sh
python3 scripts/prepare_checksheet_knowledge.py
python3 scripts/prepare_degree_requirements_knowledge.py
python3 scripts/prepare_advising_knowledge.py
python3 scripts/embed_knowledge.py general-curriculum
python3 scripts/index_knowledge.py general-curriculum
```

After indexing, run `python3 -m scripts.verify_advising_knowledge` to compare
stored documents/vectors against the prepared artifacts and run five semantic
retrieval checks using the cached Nomic model. Results are saved to
`reports/advising-verification.json`. Each requested source ranked first in
its corresponding verification query. These smoke checks validate retrieval,
not every possible advising question.
