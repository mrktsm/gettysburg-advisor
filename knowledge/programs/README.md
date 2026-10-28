# Program knowledge preprocessing

The current website export covers 56 listings and seven linked detail pages.
The saved October 25, 2026 sources produce 308 chunks and 215 complete parents
with the default settings. See the report for coverage, redirects, and conflicts.

## Generate or change settings

Run from the repository root:

```sh
# Rebuild the default export from saved sources:
python3 scripts/prepare_all_programs_site_knowledge.py
# Try different settings without replacing the default export:
python3 scripts/prepare_all_programs_site_knowledge.py \
  --window-words 350 --overlap-words 60 --experiment section-350-60
# Refresh the public website sources:
python3 scripts/prepare_all_programs_site_knowledge.py --fetch
```

The default `--strategy section` keeps labeled degree, minor, and cohort sections
separate. Short sections stay whole; longer sections use at most 250 words with
40 words of overlap, preferring line endings. Overlap must be smaller than the
window; zero disables it. Context prefixes are additional to the word limit.
Linked detail pages currently have one parent each; unlabelled prose is not
further divided by inferred scope.

Use `--strategy window` for the original whole-document baseline, which can cross
section boundaries. Named experiments save under `knowledge/programs/experiments/NAME/`;
rerunning the same name replaces that experiment. Omitting `--experiment` replaces
the default exports. Chunking experiments reuse saved sources without `--fetch`.

## Hand off to the embedding teammate

Share these three files from the **same run**:

| File | Purpose |
|---|---|
| `all-programs-site.jsonl` | Embed these child chunks in Chroma; preserve IDs and metadata. |
| `all-programs-site-parents.jsonl` | Keep separately; look up complete sections using a child's `parent_id`. |
| `all-programs-site-report.json` | Coverage, output paths, and `chunking.config_id`. |

**Whenever chunk size, overlap, strategy, or source text changes, share a new
matching set.** Your teammate regenerates embeddings in a separate Chroma
collection, then the backend switches to that collection and its matching parent
file. Keep the old collection for comparison. Upserting new chunks into the old
collection alone leaves stale records. The embedding script usually needs no change.

Check final passage lengths with the embedding tokenizer. Use the same embedding
model and compatible document/query settings during indexing and retrieval.
`embed_knowledge.py` and `chroma_knowledge.py` load only
`all-programs-site.jsonl`. They do not index parents, experiment exports, or
any older program JSONL files.

These scripts prepare text only. Chroma indexing and backend parent expansion
are separate work. Generated JSONL and experiment directories are ignored by Git,
so transfer those files explicitly; share scripts and saved sources for reproduction.

## Source and retrieval notes

Readable sources live in `knowledge/snapshots/program-curricula/`, with URLs,
fetch dates, hashes, and section ranges. Word offsets are start-inclusive and
end-exclusive. Child adjacency stays within each parent. `related_context_ids`
is a JSON-encoded list of same-source context candidates, not verified shared rules.
Check applicability and deduplicate parent sections before using expanded context.

Records retain explicit cohort wording but remain `needs_review`. Health Professions
Advising provides guidance only; Pre-law's curriculum tab is empty. An empty tab
does not establish that no requirements exist. MEIS's shared curriculum permits
four language courses while its detail page permits three; both versions remain
flagged for department review. External association sites are outside the crawl.

## Compare configurations

Start with whole-document 250/40, section-aware 250/40, section-aware 350/40, and
section-aware 250/0, each in its own named export and Chroma collection. Use the
same source snapshots, embeddings, questions, prompts, and retrieval policies.
Label required facts/source passages rather than changing chunk IDs, and reserve
held-out questions. Compare evidence completeness, wrong degree/cohort retrieval,
unsupported answers, duplicate context, token usage, and latency. Check both fixed
retrieval counts and fixed context-token budgets. No configuration is a measured
winner yet.

Run preprocessing regression checks:

```sh
python3 -m unittest discover -s tests -p 'test_*knowledge.py'
```
