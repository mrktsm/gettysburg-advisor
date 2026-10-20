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
