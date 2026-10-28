# Knowledge preparation

Prepared text for local search. The prepare scripts do not modify SQLite.
`embed_knowledge.py` turns the selected passages into local Nomic vectors.
`chroma_knowledge.py` stores the CS program passages and searches them from the terminal.

See the [planned RAG chat pipeline](rag-pipeline.md) for query embedding,
retrieval, tool calls, and answer generation.

## Generate

Run from the repository root with Python 3 (standard library only):

| Command (`python3 scripts/…`) | Output under `knowledge/` |
|---|---|
| `prepare_knowledge_samples.py` | `samples.jsonl`, `sources.json` — eight initial examples |
| `prepare_course_knowledge.py` | `courses.jsonl`, `course_extraction_report.json` |
| `prepare_checksheet_knowledge.py` | `checksheet.jsonl` |
| `prepare_cs_program_knowledge.py` | `programs/computer-science.jsonl` |
| `prepare_all_programs_site_knowledge.py` | `programs/all-programs-site.jsonl`, complete parents, coverage report |

Website scripts use saved `snapshots/*.json` offline. Add `--fetch` to download
and replace a snapshot. Snapshots retain text, URL, timestamp, and response hash.
Raw HTML and full generated JSONL exports are ignored by Git.
The all-programs pipeline uses readable sources in `snapshots/program-curricula/`
offline and a separate ignored raw-page cache. See [program preparation](programs/README.md)
for coverage, overlapping windows, and indexing guidance.

## Records and applicability

Each JSONL record has `id`, `text`, and flat `metadata` for identity, source,
section, content hash, and applicability. Course identity is `(course_id, code)`.
The all-programs export defaults to requirement sections, with overlapping windows
inside long sections. It retains degree/minor/cohort headings and complete parent
sections for retrieval expansion. The whole-document strategy remains available
for comparison; named experiments keep exports separate.

- Checksheet: Fall 2025 entrants onward, based on user confirmation.
- CS BA/BS/minor: all entry years, based on user confirmation, not an explicit
  statement on the page. Other programs do not inherit this scope.
- Program passages use website text only. `needs_review` means applicability
  is unresolved. `sources.json` inventories the initial samples only.
  The new all-programs export does not inherit the CS-only applicability confirmation.

## Course coverage and indexing

The current catalog has 63 non-administrative listings missing descriptions in
both SQLite and source JSON. The export contains 2,197 descriptions, 39 labeled
title-only records, and six term/section-specific topics. Twenty-two listings and
two administrative placeholders remain excluded; see the extraction report.
COMM 250/350 have section topics; CS 391 has sections but no topic/description.
Missing search results do not establish that a course is unavailable or retired.
Titles/topics do not establish detailed content, eligibility, or live availability.

Replace overlapping course samples when loading the full export. Use current
website program passages instead of older CS requirement samples. Remove stale
source records during re-indexing; upsert alone does not remove obsolete IDs.

## Embed and search

```sh
.venv/bin/python -m pip install -r requirements-dev.txt
python3 scripts/prepare_cs_program_knowledge.py
python3 scripts/embed_knowledge.py
python3 scripts/chroma_knowledge.py
python3 scripts/chroma_knowledge.py "What does the CS minor leave out?"
```

Prefer the root `requirements-dev.txt` (includes Nomic and Chroma). `knowledge/requirements.txt` alone still works if you only need the knowledge packages.

`embed_knowledge.py` writes `knowledge/embeddings.jsonl`, one `id` and vector
per passage. For now that is only the generated CS BA, BS, and minor file,
`programs/computer-science.jsonl`. Course descriptions, the older samples,
the checksheet, and the full catalog export are left out. Passages use Nomic's
`search_document` task. A question uses `search_query`. No API key.

`chroma_knowledge.py` with no question stores those same passages in a local
collection named `cs-programs`. It embeds them again with Nomic, rather than
reading `embeddings.jsonl`, and drops any id that is no longer in the program
file. A question on the command line searches that collection. The database
lives in `knowledge/chroma/` and is gitignored. Chat and SQLite are unchanged.

## Test

```sh
python3 -m unittest discover -s tests -p 'test_*knowledge.py'
```
