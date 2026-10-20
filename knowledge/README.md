# Initial knowledge samples

This first increment prepares eight passages from existing local sources:
two CS course descriptions and six CS major/minor requirement sections.
No webpages, embeddings, vector database, or chatbot changes are included.

## Record format

Each line of `samples.jsonl` contains `id`, `text`, and flat `metadata`.
Metadata includes source reference, document type, title, section/order,
content hash, and optional course/program identity.
`needs_review` means student/curriculum applicability is not established.
PeopleSoft's source requirement term is not an effective date for website text.
Shared grade restrictions stay with the relevant requirement passages.

## Generate

```sh
python3 scripts/prepare_knowledge_samples.py
```

Uses Python's standard library and opens SQLite read-only. Replaces only
`samples.jsonl` and `sources.json`. Your teammate can use the samples to start
Nomic/Chroma work. Additional sources will follow in separate small changes.

## Full course extraction (next increment)

```sh
python3 scripts/prepare_course_knowledge.py
python3 -m unittest discover -s tests -p test_course_knowledge.py
```

Produces ignored `courses.jsonl` and `course_extraction_report.json` locally.
The report accounts for skipped administrative placeholders and missing
descriptions, and identifies duplicate course codes. Cross-listings and duplicate
codes retain distinct `(course_id, code)` identities. Output order is stable.
SQLite remains read-only; no embeddings or semester data are generated.
Generate this file locally rather than committing thousands of generated lines.
Its course IDs overlap the course samples: replace those sample records when
loading the full export, rather than adding duplicate documents.

## Known coverage gap: missing course descriptions

Inspection on October 20, 2026 found 63 non-administrative listings without
descriptions. All 63 also lack descriptions in `data/catalog/courses.json`;
the SQLite import and passage extractor did not lose this text. Neither
alternate listings with the same course ID nor the stored term-level course
files provide replacement descriptions.

These include 24 first-year seminars, research/internship/thesis listings,
AP/IB credit entries, and selected-topics courses. They are excluded from the
description export but remain in SQLite for exact lookup. Two administrative
placeholders are skipped separately, yielding 2,197 passages from 2,262 listings
in this snapshot. Regenerate the extraction report for updated counts.

Three affected courses have scheduled sections in the stored terms:

| Course | Fall 2026 / Spring 2027 section information |
|---|---|
| COMM 250 | Topics include Everyday Life and Identity and Rhetorics of Documentary Film |
| COMM 350 | Topics include Writing with Sound and Art of Public Speaking |
| CS 391 | No section topic; course prerequisite text is available |

The other 60 have no sections in those two scraped terms; this does not establish
that they are discontinued. Prioritize official descriptions for the three
scheduled courses. COMM section topics could support separate term-specific
passages later; they are not currently exported. Do not invent descriptions or
interpret absence from semantic search as absence from the catalog or schedule.
The local `course_extraction_report.json` lists each skipped course and reason.
