# Knowledge base management

The advising knowledge base is rebuilt in three stages: prepare source text into
passages, embed the passages with Nomic, and index those vectors in Chroma. Run
all three stages after changing source content so retrieval uses matching text
and vectors. This guide covers regeneration, verification, and recovery.

## Storage and runtime behavior

The four retrieval domains are independent Chroma collections. They are
searched together by the application's `search_knowledge` tool.

| Domain | Input to preparation | Prepared passage files under `knowledge/passages/` | Chroma store under `knowledge/vector-database/` |
|---|---|---|---|
| `programs` | Readable snapshots under `knowledge/sources/program-curricula/` | `programs/programs.jsonl`; also produces `programs/programs-parents.jsonl` | `programs/chroma/` |
| `courses` | `database/course_advising.db` | `courses/courses.jsonl` | `courses/chroma/` |
| `general-curriculum` | `knowledge/sources/curriculum-checksheet.json`, `curriculum-degree-requirements.json`, and snapshots under `knowledge/sources/advising/` | `general-curriculum/checksheet.jsonl`, `general-curriculum/degree-requirements.jsonl`, and `general-curriculum/advising.jsonl` | `general-curriculum/chroma/` |
| `concepts` | `knowledge/sources/concepts/wikipedia-concepts.json` | `concepts/concepts.jsonl` | `concepts/chroma/` |

Embedding dumps live at `knowledge/embeddings/<domain>/embeddings.jsonl`.
Programs embed only child chunks from `programs.jsonl`. The application expands
matching children into complete sections using `programs-parents.jsonl`; parents
must remain available but are not embedded or indexed separately.

Chroma provides semantic evidence about course content and requirements.
SQLite provides exact catalog and section facts. Regenerating Chroma does not
refresh SQLite or scrape new course offerings. Student data in
`database/user_data.db` is separate from both.

See [the runtime pipeline](../knowledge/rag-pipeline.md) for the retrieval diagram and
[the preparation reference](../knowledge/README.md) for record and chunking details.

## Prepare the environment

Run commands from the repository root. Use the virtual environment consistently:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
```

Skip virtual environment creation if `.venv` already exists. The root dependency
file includes the knowledge packages; `knowledge/requirements.txt` alone is for
embedding and indexing dependencies, not the complete backend and test setup.
Local Nomic inference uses `nomic-embed-text-v1.5` and requires no OpenRouter or
Nomic API key. Initial model/dependency downloads may require internet access.
Preparation can use the committed readable snapshots without refreshing websites.
Program preparation may attempt a fetch if a required snapshot is missing or
incomplete; keep all source snapshots for a reproducible offline rebuild.

Confirm `database/course_advising.db` exists before preparing course passages.
The course preparation script reads this fixed repository path; it does not read
the server's `DATABASE_PATH` setting. To rebuild the catalog from updated scraped
files under `data/`, follow [the catalog database guide](../database/README.md).
That catalog operation replaces the catalog database and is a separate step.

## Preserve the current working version

Stop the backend before updating Chroma files. Rebuilds overwrite passage and
embedding exports and modify collections in place; the update across domains is
not atomic. Keep the previous knowledge tree until validation succeeds:

```bash
knowledge_backup=$(mktemp -d /tmp/advisor-knowledge-backup.XXXXXX)
cp -R knowledge "$knowledge_backup/knowledge"
printf 'Knowledge backup: %s\n' "$knowledge_backup/knowledge"
```

Record the printed path if you will use another terminal. This preserves local
generated artifacts that Git may ignore. Do not mix a previous Chroma store with
new passage exports or new program parents during recovery.

## Refresh source snapshots when needed

A rebuild using existing snapshots reproduces stored knowledge. To retrieve
current public website content, run these commands instead of the corresponding
offline prepare commands in the next section:

```bash
.venv/bin/python scripts/prepare_program_knowledge.py --fetch
.venv/bin/python scripts/prepare_checksheet_knowledge.py --fetch
.venv/bin/python scripts/prepare_degree_requirements_knowledge.py --fetch
.venv/bin/python scripts/prepare_advising_knowledge.py --fetch
```

These commands update readable snapshots as well as prepared passages. Review
the changed text, URLs, timestamps, source hashes, headings, and applicability
before continuing. A successful fetch alone does not confirm that requirements
apply to every entering class. If a parser rejects a changed website layout,
stop and update the extraction logic with tests rather than indexing incomplete
content. The course preparation script has no `--fetch` option; refresh its
catalog input through the separate scraper and catalog workflow.

Concept preparation uses the saved Wikipedia snapshot without network access.
To refresh that source from existing extracted course concepts, run:

```bash
.venv/bin/python scripts/fetch_wikipedia_concepts.py --all --refresh
.venv/bin/python scripts/prepare_concept_knowledge.py
```

Review unresolved matches and retain Wikipedia attribution, revision IDs, and
license metadata. If the underlying course concepts need regeneration too,
`scripts/extract_course_concepts.py --all --refresh` calls OpenRouter using the
configured API key and model and can incur charges. It precedes the Wikipedia
fetch step; it is unnecessary when rebuilding from stored snapshots.

## Rebuild every domain

Run each block in order, and stop if a command exits with an error. Do not
continue with a failed preparation or embedding stage.

### Prepare the passages

These commands use the stored source snapshots and existing course catalog:

```bash
.venv/bin/python scripts/prepare_course_knowledge.py
.venv/bin/python scripts/prepare_program_knowledge.py
.venv/bin/python scripts/prepare_checksheet_knowledge.py
.venv/bin/python scripts/prepare_degree_requirements_knowledge.py
.venv/bin/python scripts/prepare_advising_knowledge.py
.venv/bin/python scripts/prepare_concept_knowledge.py
```

If you already ran a source's `--fetch` preparation successfully, its passages
have already been prepared. Do not repeat that command just to proceed.

Review the course and program extraction reports:

- `knowledge/passages/courses/reports/course-extraction-report.json`
- `knowledge/passages/programs/reports/programs-extraction-report.json`
- `knowledge/reports/advising-preprocessing.json`

Check missing descriptions, exclusions, failed sources, and unexpected count
changes. Counts depend on the source version; a fixed historic count is not a
pass condition. Program preparation writes its report and exits on incomplete
coverage without replacing existing chunk and parent exports. A leftover export
can therefore be from a previous successful run.

### Regenerate the embeddings

```bash
.venv/bin/python scripts/embed_knowledge.py programs
.venv/bin/python scripts/embed_knowledge.py courses
.venv/bin/python scripts/embed_knowledge.py general-curriculum
.venv/bin/python scripts/embed_knowledge.py concepts
```

All domain passages use the `search_document` embedding task. Query embedding
uses `search_query` with the same model. General curriculum loads all three prepared
files into one embedding dump. A change to any of them requires re-embedding
that whole domain.

### Update the Chroma collections

```bash
.venv/bin/python scripts/index_knowledge.py programs
.venv/bin/python scripts/index_knowledge.py courses
.venv/bin/python scripts/index_knowledge.py general-curriculum
.venv/bin/python scripts/index_knowledge.py concepts
```

Indexing reuses a domain's embedding dump when present. It verifies that all
current passage IDs have vectors, but does not compare passage text or content
hashes against the dump. Re-embedding is required even when a text edit leaves
IDs unchanged. If no dump exists, indexing embeds at runtime instead.

Each successful index run upserts the current passages and deletes collection
IDs absent from that domain's current export. Always provide the complete
domain export; indexing a partial file can remove valid entries. Parent files
and named experiment exports do not belong in the default embedding input.

## Rebuild only the affected domain

When only program sources or chunk settings change:

```bash
.venv/bin/python scripts/prepare_program_knowledge.py
.venv/bin/python scripts/embed_knowledge.py programs
.venv/bin/python scripts/index_knowledge.py programs
```

For courses, prepare with `prepare_course_knowledge.py`, then embed and index
`courses`. For a checksheet, degree-policy, or advising change, prepare the changed
source, ensure all three general-curriculum passage files exist, then embed and
index `general-curriculum`. On a fresh checkout, run all three preparers for that
domain. For Wikipedia concepts, run `prepare_concept_knowledge.py`, then embed
and index `concepts`.
Source refresh uses the same sequence with `--fetch` on the applicable prepare
command. Changing the embedding model requires rebuilding all domains and using
that same model for runtime query embeddings.

## Validate the rebuilt knowledge base

Run the focused automated tests:

```bash
.venv/bin/python -m pytest -q \
  tests/test_course_knowledge.py \
  tests/test_program_knowledge.py \
  tests/test_checksheet_knowledge.py \
  tests/test_degree_requirements_knowledge.py \
  tests/test_advising_knowledge.py \
  tests/test_embed_knowledge.py \
  tests/test_index_knowledge.py \
  tests/test_knowledge_search.py
```

These tests check preparation, embedding contracts, indexing, and retrieval
behavior using fixtures and simulated dependencies. They do not certify that
your current Chroma files contain the intended new content. Check actual stored
retrieval separately:

```bash
.venv/bin/python scripts/index_knowledge.py programs "Economics major requirements"
.venv/bin/python scripts/index_knowledge.py courses "introductory microeconomics"
.venv/bin/python scripts/index_knowledge.py general-curriculum "first year writing requirement"
.venv/bin/python scripts/index_knowledge.py concepts "What is a binary search tree?"
.venv/bin/python scripts/index_knowledge.py "What classes should a first year economics major take?"
```

Supplying a question runs a search; a domain without a question runs indexing.
The CLI prints IDs, distances, titles, and applicability basis where present.
Confirm that relevant expected IDs appear, and inspect their prepared text and
source snapshots for accuracy. Use a query specific to each changed section as
well as these broad smoke checks. Smaller cosine distance indicates a closer
match; the CLI does not apply a universal correctness threshold.

For advising and exam-credit changes, an additional verification command checks
stored documents and vectors against prepared artifacts and performs source
retrieval checks:

```bash
.venv/bin/python -m scripts.verify_advising_knowledge
```

It requires the general-curriculum embedding dump and a cached Nomic model, and
writes `knowledge/reports/advising-verification.json`. Review the report alongside
source applicability; successful retrieval does not validate every advising answer.

Restart the backend after successful indexing. Program parent sections are
cached in memory, so an existing process can otherwise retain older parent
text. Start a new chat and ask a question about the changed content, checking
that `search_knowledge` returns the intended evidence. A missing match does not
prove that a requirement or course does not exist.

## Troubleshoot and recover

| Symptom | Cause or next step |
|---|---|
| Missing passage file | Run the corresponding prepare script. General curriculum needs checksheet, degree-requirements, and advising files. |
| Duplicate IDs or empty passages | Correct the extraction or source input and prepare again; do not remove validation to force indexing. |
| Embedding dump is missing passage IDs | Re-run embedding for that domain, then indexing. |
| Edited text is retrieved incorrectly although indexing succeeded | The dump may contain old vectors for unchanged IDs. Re-run embedding and indexing together. |
| Program coverage failure or changed page headings | Review the extraction report and source layout. Retain the previous working store until extraction is corrected. |
| Old program sections appear after rebuilding | Confirm parent exports were regenerated and restart the backend to clear its parent cache. |
| An expected course has no description | Consult the course extraction report. Title-only and section-topic evidence is limited; do not invent a description. |
| Local model download or dependency failure | Check the virtual environment, installed requirements, network access for downloads, and available disk space before retrying. |

If verification fails, keep the backend stopped and move the failed generated
files aside. Restore the affected domain's passage directory, embedding directory,
and Chroma directory together from the backup. For programs, restore the matching
parent JSONL too. If source snapshots were refreshed, restore their matching
version as well. For failures spanning domains, restore the entire backed-up
knowledge tree as a unit. Restart and repeat the retrieval checks before resuming
service. Restoring `knowledge/` does not restore a separately rebuilt catalog.

## Review and release the update

Readable snapshots in `knowledge/sources/`, built Chroma stores under
`knowledge/vector-database/`, and
`knowledge/passages/programs/programs-parents.jsonl` are committed. Most other
prepared passages, embedding dumps, reports under passage folders, raw cache,
and experiments are ignored by Git. A fresh checkout can search the committed
stores, but must prepare passages before rebuilding them.

Before committing, review `git status --short` and the source diff. Stage the
intended source snapshots, corresponding Chroma domain directories, and updated
program parents together. Stage extraction code, tests, and docs if changed.
Do not stage unrelated local changes. Include the source refresh date, affected
domains, commands run, test results, and retrieval examples in the pull request.
Deploy matching stores and parent exports together and restart the backend.
