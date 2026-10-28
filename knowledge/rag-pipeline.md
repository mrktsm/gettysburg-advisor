# RAG chat pipeline

Runtime flow for retrieval-augmented answers. Offline prepare / embed / index
live under this folder; chat calls one tool that searches all domain collections.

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
    H1 --> I["Merge by distance, dedupe, top matches"]
    H2 --> I
    H3 --> I

    D --> J["lookup_course / lookup_term / search_courses"]
    J --> K[("SQLite")]
    K --> L["Exact course and section facts"]

    I --> M["Return evidence to LLM"]
    L --> M
    M --> C

    C --> N["Generate grounded answer"]
    N --> O["Stream answer to React interface"]
```

The backend validates and executes tool calls requested by the LLM. Multiple
calls may be needed before answering; ordinary conversation may need no tools.
Use the same embedding model as indexing (`nomic-embed-text-v1.5`), with
`search_query` for questions and `search_document` for stored passages.
Domains stay separate on disk for independent indexing; the model only sees
`search_knowledge`. Retrieval still embeds child chunks; for programs, matched
children are expanded to unique parent sections (token-capped) so the model
gets complete requirement text.
