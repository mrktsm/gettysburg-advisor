# Knowledge base management

The advising knowledge base is rebuilt in three stages: prepare source text into
passages, embed the passages with Nomic, and index those vectors in Chroma. Run
all three stages after changing source content so retrieval uses matching text
and vectors. This guide covers extending, regenerating, validating, and recovering the knowledge base.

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

## Extending the knowledge base

Currently, the knowledge base consists of four domains: `programs`, `courses`,
`general-curriculum`, and `concepts`. Before adding new information, determine
whether it belongs to an existing domain or requires a new one. For example,
a new advising policy belongs to `general-curriculum`, while a new major belongs
to `programs`. There is no need to create a separate domain for every new page.

The general idea is to keep three things separate:

- **Source:** The original information, saved in a readable form.
- **Passage:** A piece of that information prepared for semantic search.
- **Embedding:** A numerical representation of the passage, stored in Chroma
  along with its text and metadata.

When extending the knowledge base, make changes at the source or preparation
level rather than manually editing generated passages, embeddings, or Chroma
files. This allows the same knowledge base to be regenerated later.

### Adding a new source or section

#### Program requirements

The program preparation script is
[`scripts/prepare_program_knowledge.py`](../scripts/prepare_program_knowledge.py).

It starts with Gettysburg's [All Programs page](https://www.gettysburg.edu/academics/all-programs),
discovers individual program pages, and extracts their curriculum sections.
The readable snapshots are stored under `knowledge/sources/program-curricula/`.

If Gettysburg introduces a new major or minor, or changes the requirements of
an existing program, refresh the program sources:

```bash
.venv/bin/python scripts/prepare_program_knowledge.py --fetch
```

The script discovers program links from the All Programs page and follows
supported program-detail links from the curriculum tab. A new requirement
section on a supported page should be picked up automatically.

However, if the new page is not discovered or uses a different HTML structure,
the discovery or extraction logic needs to be updated accordingly.

Review the readable snapshots and the program extraction report after
preparation. Each program snapshot contains the extracted `text` and `labels`.
The labels identify individual sections using word offsets and must cover
the entire nonempty document without gaps or overlaps. If the extraction
logic changes, regenerate the text, labels, and associated hashes together.

When preparing program requirements:

- Keep B.A., B.S., and minor requirements separate.
- Preserve elective rules, exceptions, and prerequisites stated in the source.
- Retain any information about the entry year or graduating class to which
  a requirement applies.
- Do not infer requirements that are not explicitly available.

For example, two requirements may look similar but apply to students who
entered Gettysburg in different years. Removing that distinction during
preparation could lead to incorrect advising.

Once the passages have been prepared, follow the **Rebuild only the affected
domain** section below to regenerate the program embeddings and Chroma
collection.

#### Course information

Unlike program requirements, course passages are generated from our SQLite
catalog database rather than directly from the college website.

[`scripts/prepare_course_knowledge.py`](../scripts/prepare_course_knowledge.py)
reads `database/course_advising.db` and generates the course passages.

If new courses or sections are added to PeopleSoft, first update the catalog
database following the [catalog database guide](../database/README.md).

Then regenerate the course passages:

```bash
.venv/bin/python scripts/prepare_course_knowledge.py
```

The prepared passages are written to:

```text
knowledge/passages/courses/courses.jsonl
```

A few things to keep in mind when preparing course information:

- Courses are identified using both their `course_id` and course `code`.
  The course code alone is not necessarily unique.
- If a course description is unavailable, the preparer may use a meaningful
  catalog title or an explicitly listed section topic instead.
- Title-only and section-topic passages are labeled accordingly. They should
  not be treated as full course descriptions.
- Missing information should not be replaced with invented descriptions.

The course knowledge collection helps the chatbot find courses based on their
content. Exact information such as meeting times, instructors, sections, and
seat counts still comes from SQLite.

Therefore, rebuilding the course knowledge collection alone does not refresh
the catalog or make its information live.

#### General curriculum and advising

The `general-curriculum` domain currently combines three passage files,
generated by the following scripts:

| Script | Information covered |
|---|---|
| `prepare_checksheet_knowledge.py` | Curriculum checksheet |
| `prepare_degree_requirements_knowledge.py` | Graduation and degree requirements |
| `prepare_advising_knowledge.py` | Advising policies, first-year guidance, and AP/IB credit rules |

If an existing page changes, use its corresponding preparation script with
the `--fetch` flag.

For example, if Gettysburg updates its advising information:

```bash
.venv/bin/python scripts/prepare_advising_knowledge.py --fetch
```

For a new heading on the checksheet or degree requirements page, check whether
the corresponding script recognizes that heading and its applicability.
Update the extraction logic and tests if necessary.

**Adding an entirely new advising page**

Suppose Gettysburg publishes another advising page that we want the chatbot
to have access to.

The easiest approach, assuming the page follows the existing website
structure, is to add it to the `SOURCES` dictionary in
[`scripts/prepare_advising_knowledge.py`](../scripts/prepare_advising_knowledge.py).

Each source has a unique slug, a title, and a URL. For example, one of our
existing entries looks like this:

```python
'academic-advising': (
    'Academic Advising',
    BASE + 'experience/support/center-student-success/academic-support/advising',
),
```

Add the new page in the same format, using its actual title and URL.

Then run:

```bash
.venv/bin/python scripts/prepare_advising_knowledge.py --fetch
```

Note that this refreshes all pages in `SOURCES`, not just the newly added page.

The readable snapshot of each page is stored at:

```text
knowledge/sources/advising/<slug>.json
```

The resulting passages are included in:

```text
knowledge/passages/general-curriculum/advising.jsonl
```

Review the extracted headings, paragraphs, and table rows against the original
page. The parser is designed around particular website content blocks. If
the new page uses an unsupported layout, update the parser or implement a
separate preparation script.

If a separate preparer generates a new JSONL file, make sure to register that
file under the `general-curriculum` entry of `DOMAINS` in
[`scripts/embed_knowledge.py`](../scripts/embed_knowledge.py). Otherwise,
the embedding script will not know that the new file exists.

Avoid extracting the same page through multiple preparation scripts. For
example, the Degree Requirements page already has its own preparer and
should not be ingested again through the advising script.

Also, make sure that conditions associated with academic rules are preserved.
An AP or IB equivalency table, for example, is not particularly useful without
its column headings and relevant score or credit policies.

After adding a new source, regenerate the entire `general-curriculum` domain's
embeddings and Chroma collection, with all registered passage files present.

If a change also affects the application's structured degree-progress
evaluation, the requirements database needs to be updated separately.
Adding information to Chroma does not change the degree-progress engine.

#### Concepts

The `concepts` domain serves a slightly different purpose from the other
three domains. It provides explanations of concepts taught in courses rather
than Gettysburg-specific academic requirements.

For example, a student might ask what a binary search tree is before deciding
whether they are interested in a data structures course.

[`scripts/prepare_concept_knowledge.py`](../scripts/prepare_concept_knowledge.py)
reads the saved Wikipedia source:

```text
knowledge/sources/concepts/wikipedia-concepts.json
```

It then generates one passage per matched concept and skips unresolved matches.

To add or refresh concepts, follow the existing course-concept extraction and
Wikipedia-fetch workflow described in **Refresh source snapshots when needed**.

When preparing these passages, preserve:

- The concept and its explanation.
- The courses associated with the concept.
- The original Wikipedia URL and revision.
- The relevant license information.

Wikipedia should be used to explain academic concepts, not to establish
Gettysburg-specific course offerings or academic requirements.

### Passage format and metadata

All four domains use the same basic passage format. The prepared passages
are stored in JSONL files, where each line represents a separate JSON object.

Each passage consists of three parts:

- `id`: A unique identifier for the passage.
- `text`: The actual text that we want to embed and retrieve.
- `metadata`: Additional information about the passage, including where it
  came from and what it represents.

When creating a new preparation script, use the shared `record()` and
`validate()` functions defined in
[`scripts/knowledge_records.py`](../scripts/knowledge_records.py).

This ensures that the newly generated passages follow the same structure
as the existing ones.

#### Required metadata

The following fields are required by `validate()`:

| Field | Purpose |
|---|---|
| `document_type` | The type of information represented by the passage. |
| `source_id` | Identifies the source or source family. |
| `source_reference` | Path to the original local source file, normally relative to the repository root. |
| `title` | A readable title for the passage or source. |
| `section` | The section from which the passage was extracted. |
| `section_order` | The position of the section in the source or prepared sequence. |
| `applicability_status` | Whether the applicability of the information has been established. |
| `content_hash` | SHA-256 hash of the stripped passage text. |
| `record_schema_version` | Version of the passage format, currently `v1`. |

The last three fields are automatically added by `record()`.

By default, `applicability_status` is set to `needs_review`. Change it to
`verified` only when the applicability of the information has actually been
established. Successfully extracting a requirement does not necessarily mean
that the requirement applies to every student.

Additional metadata depends on the type of information being prepared.
Some examples include:

- `source_url`: URL of the original webpage.
- `fetched_at`: When the source was collected.
- `source_sha256`: Hash of the original source response.
- `course_id` and `code`: Course identification.
- `entry_term_from` and `entry_term_before`: Entry-cohort applicability.
- `applicability_basis`: Explanation of how applicability was determined.
- `parent_id`: ID of the parent section associated with a child chunk.

Metadata values must be strings, integers, floats, or booleans. Do not use
nested objects, lists, or `None` values. If a list needs to be retained, it
can be represented as a string, as we do with `related_context_ids` in the
program preparation script.

Important academic conditions should also remain in the passage text itself.
Not every metadata field is passed to the language model by the current
retrieval service.

#### Creating a new passage

The following is an example of creating a passage from an already-extracted
advising section. The variables represent the actual source data.

```python
from scripts.knowledge_records import record, validate

passage = record(
    f'advising:{slug}:section:{section_order}',
    f'{title}\nSection: {heading}\n\n{body}',
    document_type='academic_advising',
    source_id=slug,
    source_reference=source_path,
    source_url=url,
    title=title,
    section=heading,
    section_order=section_order,
)

validate([passage])
```

The `source_path` must point to an existing source file. Normally, this is
a path relative to the repository root.

In a preparation script, call `validate()` on the complete list of records
before writing the JSONL file.

The validation function checks that:

- The list of records is not empty.
- Passage IDs are unique within the export.
- Passage text is not empty.
- All required metadata fields are present.
- Metadata values follow the expected types.
- The referenced local source files exist.

Passage IDs should also be distinct across domains, since the runtime
retrieval pipeline deduplicates results by ID.

Note that this validation only checks the structure of the records.
It does not verify the academic correctness of their content.

### Chunking and preserving context

Chunking refers to breaking a large document into smaller pieces of text
that can be searched individually.

One of the main challenges we encountered while preparing program requirements
was deciding where to break the text. For example, a Computer Science program
page contains B.A., B.S., and minor requirements. Simply breaking the entire
page into equally sized pieces could mix requirements belonging to different
programs.

To address this, we use a section-aware chunking strategy for program
requirements.

The implementation can be found in
[`scripts/program_chunking.py`](../scripts/program_chunking.py), which is
used by `prepare_program_knowledge.py`.

The process works as follows:

1. Identify the individual sections using their original headings.
2. Keep each complete section as a parent passage.
3. If a section is short enough, keep it intact as a single child chunk.
4. If it is too long, split it into smaller, overlapping child chunks.
5. Associate each child chunk with its original parent using `parent_id`.

Our default configuration uses:

| Parameter | Value |
|---|---|
| Chunking strategy | Section-aware |
| Maximum chunk body size | 250 words |
| Overlap | 40 words |
| Boundary preference | Original line endings where possible |

For example, consider a section containing 460 words.

A possible division would look like this:

```text
Original section: Words 1–460

Child 1: Words 1–250
Child 2: Words 211–460

Overlap: Words 211–250
```

The 40 repeated words help preserve context at the boundary between
neighboring chunks.

In the actual implementation, the first chunk may end earlier if a suitable
line ending is available. The chunk size is measured in whitespace-delimited
words, not tokens. The program title and section heading are additional
context included in the prepared child text.

#### Parent-child retrieval

Although the smaller chunks are useful for semantic search, they may not
contain all the information needed to answer a question.

For example, a child chunk might contain a list of electives, while an
exception to that list appears later in the same section.

Therefore, we retain the complete parent sections separately.

The program preparer generates two files:

```text
knowledge/passages/programs/
├── programs.jsonl
└── programs-parents.jsonl
```

`programs.jsonl` contains the child chunks that are embedded and indexed
in Chroma.

`programs-parents.jsonl` contains the complete parent sections and is not
embedded separately.

During retrieval, `expand_hits()` in
[`scripts/index_knowledge.py`](../scripts/index_knowledge.py) looks up the
parent section associated with a matching program chunk.

If multiple matching chunks belong to the same parent, they are consolidated
into one result. This allows the language model to receive the complete
requirement section rather than just an isolated piece of it.

Whenever the program sources or chunking configuration change, regenerate
both files together.

#### Experimenting with different chunk sizes

The default configuration is not necessarily optimal for every type of
document. Future developers may want to experiment with different chunk
sizes and overlap values.

For example:

```bash
.venv/bin/python scripts/prepare_program_knowledge.py \
  --window-words 350 \
  --overlap-words 60 \
  --experiment section-350-60
```

The `--experiment` flag writes the generated chunks, parents, and report
under:

```text
knowledge/experiments/section-350-60/
```

This avoids replacing the default passage exports.

Use the existing source snapshots when comparing chunking configurations.
Adding `--fetch` would also refresh the source snapshots, making it harder
to compare the effect of chunking alone.

The overlap must be nonnegative and smaller than the window size.

The script also supports `--strategy window`, which provides a whole-document
sliding-window baseline for comparison against section-aware chunking.

Once a new configuration has been selected, run the preparer with those
settings without the `--experiment` flag. Then regenerate the embeddings
and index the `programs` domain.

If the new configuration is intended to become permanent, also update the
default settings in the preparation script so that future rebuilds use it.

#### Chunking in other domains

Not every domain uses the same chunking strategy.

| Domain | Preparation approach |
|---|---|
| `programs` | Section-aware overlapping chunks with complete parent sections |
| `courses` | Course descriptions or labeled title/topic evidence |
| `general-curriculum` | Heading-based sections, paragraphs, and table rows |
| `concepts` | One passage per matched concept |

When adding a new source, consider the structure of its information before
deciding how to divide it. For example, breaking an academic credit-equivalency
table into arbitrary word windows could separate the credit information
from the exam to which it belongs.

### Adding an entirely new domain

A new domain may be appropriate when the information is meaningfully
different from the existing four domains and needs to be maintained
independently.

Adding a new folder under `knowledge/` alone is not enough. The preparation,
embedding, and indexing stages must all know about the new domain.

Suppose we want to introduce a new domain called `student-resources`.

The following is a hypothetical example showing how to extend the existing
pipeline. This domain does not currently exist in the repository.

#### Step 1: Prepare the source and passages

Save the readable source snapshots under:

```text
knowledge/sources/student-resources/
```

Create a preparation script, for example:

```text
scripts/prepare_student_resources_knowledge.py
```

The responsibility of this script is to read the saved source information,
clean and divide it into appropriate passages, attach the necessary metadata,
and write the resulting JSONL file to:

```text
knowledge/passages/student-resources/student-resources.jsonl
```

Use the shared `record()` and `validate()` functions described earlier.

For a simple example of an existing standalone domain preparer, refer to
`prepare_concept_knowledge.py`. For website extraction, refer to the
existing program or advising preparation scripts.

The new preparer should ideally support preparing passages from saved sources
without requiring another network request every time.

#### Step 2: Register the domain for embedding

Open:

```text
scripts/embed_knowledge.py
```

Add the following entry to the existing `DOMAINS` dictionary:

```python
"student-resources": {
    "passages": "passages/student-resources/student-resources.jsonl",
    "embeddings": "embeddings/student-resources/embeddings.jsonl",
},
```

These paths are relative to the `knowledge/` directory.

If the domain consists of multiple prepared passage files, the `passages`
field can instead contain a list of paths, as is currently done for
`general-curriculum`.

#### Step 3: Register the domain for indexing

Open:

```text
scripts/index_knowledge.py
```

Add a corresponding entry to its `DOMAINS` dictionary:

```python
"student-resources": {
    "chroma": "vector-database/student-resources/chroma",
    "collection": "student-resources",
},
```

Make sure the domain name is consistent in both dictionaries.

There is no need to implement a separate embedding or indexing pipeline.
The existing scripts handle local Nomic embedding, Chroma collection
creation, indexing, and removal of outdated passage IDs.

#### Step 4: Generate the knowledge collection

Once the preparation script and both domain configurations have been
implemented, run the following commands from the repository root:

```bash
.venv/bin/python scripts/prepare_student_resources_knowledge.py

.venv/bin/python scripts/embed_knowledge.py student-resources

.venv/bin/python scripts/index_knowledge.py student-resources
```

This generates the prepared passages, their embeddings, and the new
Chroma collection.

#### Step 5: Integrate the domain with the chatbot

By default, `search_all()` in `index_knowledge.py` searches every domain
registered in its `DOMAINS` dictionary.

Therefore, the new domain will automatically be included in searches made
through the existing `search_knowledge` tool.

There is no need to create a separate tool simply because we have introduced
another domain.

However, review the tool description in:

```text
server/llm/tools.py
```

and the model instructions in:

```text
server/llm/prompt.py
```

Make sure the language model knows when it should retrieve information from
this type of knowledge.

If the new domain requires additional metadata to be returned to the model,
update:

```text
server/services/knowledge_search.py
```

For example, the `concepts` domain returns additional information regarding
the Wikipedia source and the courses that cover the concept.

One thing to note is that the current parent-child expansion logic is specific
to the `programs` domain. Adding a `parent_id` field to another domain does
not automatically enable parent-child retrieval for that domain.

#### Step 6: Test the new domain

Test the new preparation script using representative source data, including
missing or malformed content.

Extend the relevant existing tests:

```text
tests/test_embed_knowledge.py
tests/test_index_knowledge.py
tests/test_knowledge_search.py
```

Then test the newly generated collection using a question that should
retrieve information from the new domain:

```bash
.venv/bin/python scripts/index_knowledge.py student-resources "<relevant question>"
```

Also test the same question without specifying the domain:

```bash
.venv/bin/python scripts/index_knowledge.py "<relevant question>"
```

The second command reflects how the chatbot searches across all registered
domains.

Currently, the runtime retrieves up to three matches from each domain,
merges them by cosine distance, removes duplicates, and returns up to six
results after parent expansion.

Adding another domain changes the pool of competing matches. Therefore,
make sure the new information is retrievable without unnecessarily
displacing relevant course or requirement information.

Follow the validation procedures in the sections below before deploying
the updated knowledge base.

Finally, update the domain table and rebuild commands in this guide,
`knowledge/README.md`, and `knowledge/rag-pipeline.md` to reflect the new
domain.

Commit the readable sources, preparation script, configuration changes,
tests, and built Chroma collection together. If the new domain requires
additional runtime artifacts, make sure those files are included in Git
and the backend build rather than ignored as local generated files.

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
