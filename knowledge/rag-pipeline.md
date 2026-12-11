# RAG chat pipeline

This document describes how the chatbot retrieves academic information
and uses it to generate answers.

The offline preparation, embedding, and indexing stages are responsible
for building the knowledge collections. At runtime, the chatbot accesses
these collections through a single tool called `search_knowledge`.

```mermaid
flowchart TD
    A["Student question"] --> B["FastAPI backend"]
    B --> C["LLM"]
    C --> D{"Tool requested"}

    D --> E["search_knowledge(query)"]
    E --> F["Nomic embeds the search query once"]
    F --> G["Query vector"]

    G --> H1["Chroma programs"]
    G --> H2["Chroma courses"]
    G --> H3["Chroma general-curriculum"]
    G --> H4["Chroma concepts"]

    H1 --> I["Merge by distance and remove duplicates"]
    H2 --> I
    H3 --> I
    H4 --> I

    I --> P["Expand matching program chunks to parent sections"]

    D --> J["lookup_course / lookup_term / search_courses"]
    J --> K[("SQLite")]
    K --> L["Exact course and section facts"]

    P --> M["Return evidence to LLM"]
    L --> M
    M --> C

    C --> N["Generate grounded answer"]
    N --> O["Stream answer to React interface"]
```

## Runtime retrieval

When the model requests `search_knowledge`, the backend embeds the search
query once using our local `nomic-embed-text-v1.5` model.

The same query vector is used to search all four knowledge domains:

| Domain | Information covered |
|---|---|
| `programs` | Major and minor requirements, and program-specific guidance |
| `courses` | Course descriptions, titles, and section topics |
| `general-curriculum` | Curriculum, graduation requirements, advising policies, and AP/IB credit rules |
| `concepts` | Explanations of academic concepts associated with courses |

By default, the retrieval pipeline requests up to three matches from each
domain. These matches are merged and ranked according to their cosine
distance, with duplicate IDs removed.

For program requirements, matching child chunks are expanded into their
complete parent sections. Multiple matches belonging to the same parent
are consolidated. The pipeline returns up to six final results after
this expansion.

This allows the model to receive relevant information while preserving
important rules and exceptions that may not appear in an individual chunk.

The embedding model must remain consistent between preparation and retrieval.
Stored passages use Nomic's `search_document` task, while incoming queries
use `search_query`.

## Semantic search vs. exact information

The knowledge collections are used for questions that require finding
information based on meaning.

For example:

- What courses are related to astronomy?
- What are the requirements for a Computer Science minor?
- What is a binary search tree?

Exact course and section information, on the other hand, comes from
our SQLite catalog through the appropriate lookup and search tools.

For example:

- When does CS 216 meet?
- Who teaches a particular section?
- How many seats are available in the stored catalog?

The language model does not access SQLite or Chroma directly. It requests
a tool, and the backend validates and executes the request.

Some questions may require both semantic search and exact course lookups.
Other questions may not require any tools.

## Maintaining the knowledge base

The four domains are stored in separate Chroma collections so they can
be prepared and rebuilt independently.

For instructions on adding new sources, modifying chunking configurations,
extending the knowledge base, regenerating the collections, and validating
retrieval, see:

- [Knowledge base management](../docs/knowledge-base-management.md)
- [Knowledge preparation reference](README.md)