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
SQLite remains read-only; no embeddings are generated. Stored section topics
retain their term and section identity; availability must still be checked separately.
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
AP/IB credit entries, and selected-topics courses. The original export excluded
all 63 and produced 2,197 description passages. The current export also uses
informative titles and explicit section topics, without inventing descriptions.
All listings remain in SQLite for exact lookup. Regenerate the extraction report
for updated counts and per-course coverage.

Three affected courses have scheduled sections in the stored terms:

| Course | Fall 2026 / Spring 2027 section information |
|---|---|
| COMM 250 | Topics include Everyday Life and Identity and Rhetorics of Documentary Film |
| COMM 350 | Topics include Writing with Sound and Art of Public Speaking |
| CS 391 | No section topic; course prerequisite text is available |

The other 60 have no sections in those two scraped terms; this does not establish
that they are discontinued. Prioritize official descriptions for the three
scheduled courses. COMM section topics are now separate term/section-specific
passages. CS 391 remains excluded because its generic title and absent topic do
not establish subject content. Do not invent descriptions or
interpret absence from semantic search as absence from the catalog or schedule.
The report lists remaining skipped courses and reasons. `missing_descriptions`
retains all 63 cases with any fallback passage IDs; `exported_listings` counts
unique course identities while `exported_passages` also counts separate topics.

### Fallback evidence policy

- Full descriptions use `evidence_type=description`, `description_status=available`.
- Informative titles use `evidence_type=title_only`, `description_status=missing`.
  Their text explicitly states the description is unavailable. The title record
  reuses the description ID so a later real description can replace it.
- Missing-description courses with nonblank topics on Active stored sections
  produce `document_type=section_topic` records with term, class number, and
  section metadata. These are scoped source labels, not inferred descriptions.
- A conservative keyword filter excludes generic topic/research/thesis/internship
  labels and AP/IB credit entries from title-only retrieval. This is a coverage
  choice, not an official classification; review misses before expanding it.
- The current snapshot has 2,197 description, 39 title-only, and 6 topic passages
  covering 2,238 listings. Twenty-two missing-description listings and two
  administrative placeholders remain excluded. No section topic establishes
  live availability, assignments, workload, or prerequisites.

Evaluate title/topic retrieval before treating these weaker records as reliable
recommendation evidence. When re-indexing, remove obsolete topic IDs per source;
an upsert alone does not remove records for topics no longer exported.

## Curriculum checksheet (Fall 2025 entrants onward)

Run `python3 scripts/prepare_checksheet_knowledge.py` offline to generate five
passages in ignored `checksheet.jsonl`. Use `--fetch` explicitly to refresh the
official page. The tracked `snapshots/curriculum-checksheet.json` retains extracted
headings/lists, URL, fetch time, and raw-response hash; raw HTML stays local.
Each category includes all counting restrictions; a separate notes record ensures
the capstone requirement is also discoverable. Cohort applicability is verified
from the user's clarification, not inferred from the page or graduation year.
This is not a complete degree audit. Changed headings fail for manual review.
Run `python3 -m unittest discover -s tests -p test_checksheet_knowledge.py` to test.
