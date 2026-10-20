# Knowledge preparation

Prepared text for Chroma later. The prepare scripts do not modify SQLite.
`embed_knowledge.py` turns the selected passages into local Nomic vectors.

## Generate

Run from the repository root with Python 3 (standard library only):

| Command (`python3 scripts/…`) | Output under `knowledge/` |
|---|---|
| `prepare_knowledge_samples.py` | `samples.jsonl`, `sources.json` — eight initial examples |
| `prepare_course_knowledge.py` | `courses.jsonl`, `course_extraction_report.json` |
| `prepare_checksheet_knowledge.py` | `checksheet.jsonl` |
| `prepare_cs_program_knowledge.py` | `programs/computer-science.jsonl` |

Website scripts use saved `snapshots/*.json` offline. Add `--fetch` to download
and replace a snapshot. Snapshots retain text, URL, timestamp, and response hash.
Raw HTML and full generated JSONL exports are ignored by Git.

## Records and applicability

Each JSONL record has `id`, `text`, and flat `metadata` for identity, source,
section, content hash, and applicability. Course identity is `(course_id, code)`.
Programs use one file per department, distinguishing degrees and minors in metadata.

- Checksheet: Fall 2025 entrants onward, based on user confirmation.
- CS BA/BS/minor: all entry years, based on user confirmation, not an explicit
  statement on the page. Other programs do not inherit this scope.
- Program passages use website text only. `needs_review` means applicability
  is unresolved. `sources.json` inventories the initial samples only.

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

## Embed

```sh
.venv/bin/python -m pip install -r knowledge/requirements.txt
python3 scripts/embed_knowledge.py
```

Writes `knowledge/embeddings.jsonl`, one `id` and vector per passage. For now
that is only the generated CS BA, BS, and minor file,
`programs/computer-science.jsonl`. Course descriptions, the older samples,
the checksheet, and the full catalog export are left out. Run
`prepare_cs_program_knowledge.py` first. Passages use Nomic's
`search_document` task. A question uses `search_query`. No API key, and
Chroma is not involved yet.

## Test

```sh
python3 -m unittest discover -s tests -p 'test_*knowledge.py'
```
