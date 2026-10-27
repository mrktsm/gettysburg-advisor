# Knowledge preparation

Prepared text for future Nomic/Chroma indexing. These scripts generate passages,
not embeddings, and do not modify SQLite.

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

## Test

```sh
python3 -m unittest discover -s tests -p 'test_*knowledge.py'
```
