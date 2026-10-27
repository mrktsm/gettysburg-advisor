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

## Embed and search

```sh
.venv/bin/python -m pip install -r knowledge/requirements.txt
python3 scripts/prepare_cs_program_knowledge.py
python3 scripts/prepare_checksheet_knowledge.py
python3 scripts/chroma_knowledge.py
python3 scripts/chroma_knowledge.py "What does the CS minor leave out?"
```

`chroma_knowledge.py` computes embeddings itself (via `embed_knowledge.py`'s
`embed_passages`/`passages`) and indexes in one step; there is no separate
embed step to run first. `embed_knowledge.py`'s own `main()` is a standalone
helper that instead writes `knowledge/embeddings.jsonl` for inspection --
nothing downstream reads that file.

`passages()` combines `programs/*.jsonl` with top-level `knowledge/*.jsonl`
files whose every record carries a non-empty `id`, `text`, and
`metadata.source_id` (not a bare glob: `embeddings.jsonl`, this script's own
prior output, fails that check and is never re-ingested). That currently
picks up the CS BA/BS/minor file (`programs/computer-science.jsonl`) and the
Gettysburg Curriculum checksheet (`checksheet.jsonl`), which is the v1
intent -- but it also happens to pick up `samples.jsonl` today, since its
older program/course records carry a real `source_id` too and the check
doesn't otherwise distinguish them; see Spec Change Log /
Review Triage Log in `spec-3-1-knowledge-pipeline-fixes.md` for this known
gap. Passages use Nomic's `search_document` task. A question uses
`search_query`. No API key.

`chroma_knowledge.py` with no question stores those same passages in a local
collection named `cs-programs`. It embeds them again with Nomic, rather than
reading `embeddings.jsonl`, and drops any id that is no longer in the program
file. A question on the command line searches that collection. The database
lives in `knowledge/chroma/` and is gitignored. Chat and SQLite are unchanged.

## Test

```sh
python3 -m unittest discover -s tests -p 'test_*knowledge.py'
```
