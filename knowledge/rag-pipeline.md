# RAG chat pipeline

Runtime flow, separate from offline knowledge preparation. The chatbot's tool
loop already calls `search_program_requirements` (Nomic/Chroma retrieval),
alongside its SQLite tools.

```mermaid
flowchart TD
    A["Student question"] --> B["FastAPI backend"]
    B --> C["LLM"]
    C --> D{"Tool requested"}

    D --> E["search_knowledge(query)"]
    E --> F["Nomic embeds the search query"]
    F --> G["Query vector<br/>768 numbers"]
    G --> H[("Chroma: compare against stored vectors")]
    H --> I["Relevant passages and sources"]

    D --> J["lookup_course / lookup_term"]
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
The query embedded by Nomic can be rewritten by the LLM using conversation
contexts.
Use the same embedding model/configuration as the indexed documents, with
`search_query` for queries and `search_document` for stored passages.

