---
name: 'CS440 Course Advisor'
type: architecture-spine
purpose: build-substrate
altitude: feature
paradigm: 'Plain layered backend (routes/ -> services/ -> llm/ + rules/ + stores/)'
scope: 'CS440 Course Advisor (whole product, brownfield) — driven by prd-cs440-2026-10-19'
status: final
created: '2026-10-19'
updated: '2026-10-21'
binds: [1, 2, 3, 4, 5, 6, 7, 8, 9]
sources: ['_bmad-output/planning-artifacts/prds/prd-cs440-2026-10-19/prd.md']
companions: []
---

# Architecture Spine — CS440 Course Advisor

## Design Paradigm

Plain layered backend, ratified directly from the existing brownfield code (not assumed from the old spine):

- **routes/** — FastAPI route handlers. Validate requests (pydantic), translate HTTP in/out, and call exactly one services/ function per action. Never touch persistence, the LLM SDK, or rules/ directly.
- **services/** — orchestration. No HTTP-specific objects, no raw SQL, no genai SDK imports. Calls llm/, rules/, and stores/ to do the actual work.
- **llm/** — the one seam where the Gemini SDK (google-genai) is imported. Isolates the manual tool loop and now embeddings behind a provider-agnostic interface.
- **rules/** — pure, deterministic functions only. No SQL, no LLM, no FastAPI imports. Narrowed this run to schedule-conflict detection and course-set construction (was a broader requirement-evaluator before the vector-DB pivot).
- **stores/** — the only modules allowed to touch persistence, SQL or vector: `catalog_store.py`, `session_store.py`, `requirement_store.py`.

## Invariants & Rules

### AD-1 — stores/ boundary rule

- **Binds:** all persistence access (Features 1–9, wherever course, session, or requirement data is read or written)
- **Prevents:** SQL or vector-store queries creeping into routes/, services/, llm/, or rules/ — persistence logic scattering as the module surface grows from one database to three
- **Rule:** Only modules under `backend/stores/` may open a DB connection or issue a query (SQL or vector). `catalog_store.py` is the sole reader of `course_advising.db`, `session_store.py` is the sole reader/writer of `user_data.db`, `requirement_store.py` is the sole reader of the ChromaDB store at `database/chroma_store/` (AD-10, AD-13). Every other layer calls through a store function, never a raw connection.
- **Not yet true in the code — this is a migration, not a formalization.** `backend/db.py` today only centralizes *connection-opening* (`connect_readonly`); the actual SQL lives directly inside `backend/services/course_lookup.py` and `backend/services/term_lookup.py`. Adopting this AD requires moving that existing SQL into a new `catalog_store.py` before any new feature work builds on top of it.

### AD-2 — A-by-reference component hydration

- **Binds:** Feature 5 (Conversational Advisor), Feature 6 (Course Recommendations & Shortlist), Feature 7 (Course Set Builder); FR-19, FR-20, FR-28a
- **Prevents:** the LLM authoring any displayed fact (course title, section time, progress status) directly into a component's props — a fabrication path that matters more now that Degree Progress is RAG-based rather than deterministic
- **Rule:** Every display-tool call passes IDs/keys only (course_id, section class_number, requirement_line id); the backend hydrates all rendered fields from stores/ before emitting the component event. No tool may place a free-text display value the model generated into a props object. This applies equally to FR-28a's student-initiated lookup-and-add card: resolving the student's search to a `course_id`/section and hydrating it is the same `catalog_store.py` path Feature 6's suggested cards already use, not a lighter-weight client-only affordance that fabricates placeholder section/eligibility text for a card the student searched for themselves.
- **[ADOPTED]** — carried from the Oct-7 spine unchanged.

### AD-3 — /chat stream protocol

- **Binds:** Feature 5, Feature 6, Feature 7, Feature 8 (anything rendered inline in chat)
- **Prevents:** ad hoc, per-feature event shapes; a client that must special-case each new component type instead of resolving it through one registry
- **Rule:** The `/chat` NDJSON stream carries exactly three event types: `text`, `component`, `error`. A component event is `{type: "component", component: <registered name>, props: {...}}`. Each component type gets one dedicated backend display tool (`show_course_cards`, `show_progress`, `show_course_set`, …), one backend pydantic props model, one matching client TS type, and one registry entry; the client ignores any component name it doesn't recognize rather than erroring. The backend registry is the single dict in `backend/components/registry.py` (component name → pydantic model); the client registry is the single map in `client/src/chat/components/registry.ts` (component name → renderer). No other file may define a second registry — a builder adding a component type edits these two files, never invents a parallel lookup.
- **[ADOPTED]** — carried from the Oct-7 spine unchanged.

### AD-4 — Single mutation path per action

- **Binds:** FR-4 (profile edits), FR-25/26/27 (feedback marks & shortlist), FR-29 (ranking), FR-35 (finalize course set)
- **Prevents:** two entry points (e.g. a chat tool and a REST route) independently writing the same piece of session state and drifting out of sync on validation or side effects
- **Rule:** Each state-mutating student action has exactly one services/ function that performs the write; every entry point that can trigger that action calls through that same function rather than touching stores/ directly or re-implementing the mutation inline. That function lives in one `backend/services/<feature>.py` module named for the Feature it belongs to (e.g. `services/shortlist.py` for feedback marks, `services/course_set.py` for ranking/finalize) — a new entry point for an existing action imports the existing function from that module; it never creates a second one because it couldn't find the first.

### AD-5 — LLM provider seam isolation

- **Binds:** all model-provider calls (chat completion, tool loop, embeddings)
- **Prevents:** Gemini-specific types/calls leaking into services/, routes/, or rules/, which would turn a future provider swap into a cross-cutting rewrite instead of a seam swap
- **Rule:** All `google-genai` usage — chat, the manual tool loop, and now embeddings (AD-11) — stays behind `backend/llm/`; services/ call it through a provider-agnostic interface, never importing the genai SDK directly.
- **[ADOPTED]** — `gemini_client.py` already isolates chat/tool-loop usage; this run extends the same seam to embeddings.

### AD-6 — Session/identity

- **Binds:** Feature 1 (Intake & Profile), Feature 6 (Shortlist), Feature 7 (Course Set), Feature 8 (Export); NFR-3
- **Prevents:** ambiguous privacy-notice gating and scattered new-vs-stale-token checks that lazy (on-first-request) session creation would cause; cookie-lifecycle/CORS friction a cookie-based design would cause
- **Rule:** A session is created explicitly via `POST /sessions`, which returns an opaque token (AD-7). The client sends it back on every subsequent request via the header `X-Session-Id` — this exact name, not a project-specific variant (`Authorization: Bearer`, `X-Session-Token`, etc.). A request bearing a token the server no longer recognizes as live gets `410 Gone`, not a silent new session. Converges independently with the Oct-7 spine's AD-12 and with the Epic 1 story draft that already named this same header.

### AD-7 — Session lifecycle

- **Binds:** Feature 1, Feature 6, Feature 7, Feature 8; NFR-3
- **Prevents:** idle sessions accumulating unbounded in `user_data.db`; a request being served against a session that is stale but not yet swept
- **Rule:** Tokens are generated with `secrets.token_urlsafe(32)`, not UUID4. A periodic in-process sweep deletes any session row idle longer than `SESSION_IDLE_MINUTES` (default 120, env-configurable). Independently, every request reads `last_active_at` and returns 410 if the session is stale even before the next sweep runs. FR-38's explicit "end chat" action triggers the same deletion immediately, through the same deletion path the sweep uses — a student who explicitly ends the chat does not wait out the idle window for their data to actually disappear.

### AD-8 — Narrowed rules/ package

- **Binds:** FR-31 (conflict-aware set construction), FR-33 (three candidate sets)
- **Prevents:** rules/ regrowing into the old all-encompassing requirement-evaluator it was before the vector-DB pivot — scope creep that would pull SQL/LLM/FastAPI dependencies into what must stay a pure, synthetic-profile-testable package
- **Rule:** `backend/rules/` contains only schedule-conflict detection and course-set construction. No module under rules/ imports a DB driver, the genai SDK, or FastAPI. Every function in rules/ must be exercisable from a synthetic student profile with no live DB connection and no API key.

### AD-9 — Double-counting enforcement

- **Binds:** FR-5b (double-counting policy), FR-19 (no fabrication)
- **Prevents:** the double-counting policy being enforced only by prompting the model to "remember" the rule — a soft constraint the RAG pivot makes riskier to trust, since progress reasoning is retrieval-based rather than deterministic
- **Rule:** Progress reasoning returns structured attribution tuples as its unit of output, never free prose — shape fixed as `{course: {course_id, code}, program: str, requirement_line: str}`, matching the `(course_id, code)` course identity already used by `course_advising.db` (Consistency Conventions). This is the only shape any caller may construct or consume; `llm/` is responsible for coercing the model's tool-call response into exactly this shape before it reaches `rules/`. A deterministic dedupe function in `rules/attribution.py` applies the within-program no-double-count rule to those tuples before the progress panel renders; a course may still satisfy one major/minor line and one gen-ed/graduation line simultaneously (cross-category double-counting remains allowed).

### AD-10 — Vector database: ChromaDB

- **Binds:** Feature 2 (Degree Progress), Feature 9 (Structured Requirement & Prerequisite Data); FR-7, FR-39, FR-40
- **Prevents:** per-caller drift on how the vector store is opened, where its data lives, and what counts as "no match" — each would otherwise be re-decided ad hoc as new callers are added
- **Rule:** Requirement-content retrieval runs against ChromaDB (PyPI package `chromadb`), via a `PersistentClient` pointed at an explicit on-disk path (`database/chroma_store/`, AD-13) — embedded/local, no separate server process, consistent with this project's local-first convention. **[REVERSED at Update]** — this was originally overridden by the user to sqlite-vec (to stay inside a SQLite-only persistence model); that override is itself now reversed back to the architect's original recommendation, trading the sqlite-vec extension-loading friction (`enable_load_extension` + compiled binary) and missing built-in embedding-generation story for ChromaDB's native vector-search ergonomics, at the cost of reintroducing a second persistence technology alongside SQLite. All *runtime* access goes through `stores/requirement_store.py` (AD-1) — no `routes/`, `services/`, `llm/`, or `rules/` module opens a ChromaDB client directly. The offline scrape-and-embed ingestion pipeline (AD-13) is the one other code path allowed to open a client against this same store — same exception `build_db.py` already has for `course_advising.db` — but never concurrently with the backend process (see concurrency rule below).
  - **Distribution (verified at this Update, re-verify before upgrading):** install the canonical `chromadb` PyPI package; requires Python ≥3.9. Pin an exact version — `1.5.9` is the latest as of this Update, but treat "pin exact, re-check before bumping" as the rule, not an assumed release cadence: the project's actual release history shows no new version since May 2026, so "frequent releases" cannot be relied on to self-correct a stale pin.
  - **Security — never run ChromaDB's server mode.** Use `PersistentClient` only; never `chroma run` / `HttpClient`, and never pass `trust_remote_code=True` to any embedding-function config. CVE-2026-45829 ("ChromaToast," CVSS 10, pre-auth RCE) lets a malicious model reference execute code on ChromaDB's HTTP collections-creation endpoint *before* auth runs — it is unpatched as of this Update. This project's embedded/no-server design is not vulnerable by construction (no listening port, no collections-creation HTTP endpoint exists), but that protection only holds as long as nothing ever starts ChromaDB's server — stated explicitly here so a later "let's add a `chroma run` sidecar for debugging" doesn't silently reopen it.
  - **Concurrency — single writer/reader process.** `PersistentClient` is not safe for concurrent multi-process access against the same on-disk path (unlike sqlite-vec's SQLite/WAL-backed access, which tolerated this). The backend runs as a single uvicorn worker process against `database/chroma_store/` (no `--workers > 1` while this store is local-file-backed); `requirement_store.py` holds one module-level client/collection handle, opened once, never re-opened per request. The ingestion pipeline (AD-13) must not run while the backend process holds this store open — refresh procedure is: stop the backend, run ingestion, restart. If this becomes a real operational constraint later, the fix is a client-server ChromaDB deployment, not a workaround here.
  - **Collection identity.** Exactly one collection name, defined as a constant in `requirement_store.py` (e.g. `REQUIREMENT_COLLECTION_NAME`) and imported by both the read path and the ingestion pipeline — never a literal re-typed in a second place. `get_or_create_collection` fails silently (returns an empty collection) on a name mismatch rather than erroring, so a typo or drift here degrades every query into a false "no match" with no exception raised — the shared constant is what prevents that.
  - **Distance metric.** The collection is created with an explicit `metadata={"hnsw:space": "cosine"}` (never left at Chroma's implicit default) and never changed without a full re-ingestion — FR-40's confidence threshold is a raw similarity-score constant that only means the same thing run to run if the distance space never silently drifts.
  - **Record shape.** The stable `requirement_line` key (below) is the ChromaDB record's `id` field — its one required, unique identifier — with page/program/source-URL context in `metadata`. An independently-built ingestion pipeline and read path only agree on "what identifies a record" if both are told it's the `id`, not left to infer it from `metadata`.
  - **FR-40's confidence threshold** (the similarity-score cutoff below which a vector query counts as "no match," feeding FR-8a) is a constant defined once in `requirement_store.py`, not re-decided per caller — any module querying this store gets the same "no match" behavior for free rather than re-implementing the cutoff.
  - **`requirement_line` identity**: `requirement_store.py` is the sole owner of what a `requirement_line` identifier *is* — a stable string key derived from the source page/section (e.g. a slug), never a raw ChromaDB document/id. Collection ids are not guaranteed stable across re-ingestion (AD-13's refresh pipeline may recreate the collection); `rules/attribution.py` (AD-9) persists and dedupes against the stable key only, never the underlying id.

### AD-11 — Embedding source: Gemini embedding API

- **Binds:** Feature 9, FR-39
- **Prevents:** adding a second model-provider dependency purely for embeddings
- **Rule:** Requirement-page embeddings are generated via Gemini's embedding API, reusing the already-adopted `google-genai` client (AD-5's seam), not a separate embedding library/provider. This choice is orthogonal to, and unaffected by, the vector-store engine choice (AD-10) — true under both sqlite-vec and the now-reversed ChromaDB choice.

### AD-12 — PDF export is entirely client-side

- **Binds:** Feature 8 (Advising Report Export); FR-36, NFR-3
- **Prevents:** the backend becoming a second place session data must be handled correctly after the session ends, and a new backend PDF-generation dependency
- **Rule:** The advising-report PDF is generated in the browser via a JS PDF library, built from component props already hydrated to the client (AD-2). The backend has no export route, endpoint, or PDF dependency; NFR-3 (nothing outlives the session but the PDF) is satisfied structurally, not by convention.

### AD-13 — Requirement vectors live in their own persistence, separate from the two SQLite files

- **Binds:** Feature 9; FR-39, FR-41
- **Prevents:** folding vector content into `course_advising.db` or `user_data.db`, mixing a shared/official, independently-refreshed content source into stores owned by a different lifecycle (catalog builds, session churn)
- **Rule:** ChromaDB's (AD-10) persistent store lives at `database/chroma_store/`, alongside — not inside — `course_advising.db` and `user_data.db`. **[AMENDED at Update]** — was a third SQLite file (`requirement_vectors.db`) under the prior sqlite-vec engine choice; now a ChromaDB `PersistentClient` directory instead, since the engine is no longer SQLite-based. It is read-only *to the backend* at runtime, accessed solely via `backend/stores/requirement_store.py` (AD-1), and is populated/refreshed by its own scrape-and-embed ingestion pipeline, separate from `build_db.py` — run only while the backend is stopped (AD-10's concurrency rule), never concurrently. ChromaDB's on-disk format has no documented cross-version stability guarantee; this is tolerable specifically because the store is a fully rebuildable artifact of the ingestion pipeline (re-run it after any ChromaDB upgrade) rather than a source of record — nothing here is hand-authored or irreplaceable.

### AD-14 — Session state read via tools, not wholesale injection

- **Binds:** Feature 5 (Conversational Advisor); NFR-4, Privacy Constraints
- **Prevents:** the full student profile (intake answers, shortlist, course set) being attached to every `/chat` request by default — the only way NFR-4's "model receives only what the current question needs" can be an enforced property rather than a hopeful default
- **Rule:** The advisor never receives the student's full profile as part of its base context. It reads session state (profile fields, shortlist, course set) only through dedicated read tools (e.g. `get_profile`, `get_shortlist`) called on demand, same as it reads catalog/requirement data. No code path attaches `session_store` output directly to the LLM request body.

### Dependency direction

```mermaid
graph LR
  routes --> services
  services --> llm
  services --> rules
  services --> stores
  stores --> catalog_store["catalog_store.py"]
  stores --> session_store["session_store.py"]
  stores --> requirement_store["requirement_store.py"]
  catalog_store --> course_advising_db[("course_advising.db")]
  session_store --> user_data_db[("user_data.db")]
  requirement_store --> chroma_store[("database/chroma_store/")]
```

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming (entities, vocabulary) | Canonical terms per PRD §3 Glossary: Student, Course, Section, Session, Intake, Profile, Progress panel, Shortlist, Course set, Candidate, Advising report. Requirement status is one of `met` / `in progress` / `not met` — **not** `outstanding` (brownfield-constraint correction from the Oct-7 spine). |
| Feedback marks | Exactly three values: `not_for_me` / `interested` / `definitely_taking` (internal/enum values); UI copy renders "not interested" / "interested" / "definitely taking" per FR-25. No fourth action. |
| Data & formats (ids, keys) | A course is identified by `(course_id, code)`; a section is identified by `(term, class_number)` — both per the existing `course_advising.db` schema conventions, reused rather than re-derived for the new stores (session_store, requirement_store). |
| State & error handling | Tools/service functions return status envelopes (e.g. `{status: "ok"|"error", ...}`); they never raise past the service boundary. Any user-visible error is a short, plain-language message — no stack traces, API errors, or internal identifiers (FR-21, NFR-6, NFR-8). |

## Stack

| Name | Version |
| --- | --- |
| FastAPI | `fastapi<1` |
| ASGI server | `uvicorn` |
| Gemini client (chat + embeddings) | `google-genai>=2,<3` |
| React | 19 |
| Vite | 7 |
| TypeScript | 5.9 |
| Tailwind CSS | 3 |
| framer-motion | 12 |
| ChromaDB (new) | `1.5.9` (verified current at this Update — no release since May 2026, so "frequent releases" is not a safe assumption; re-verify directly against PyPI before bumping, don't assume cadence). Requires Python ≥3.9. **[REPLACES sqlite-vec]** — the prior spine pinned `sqlite-vec 0.1.11`; see AD-10. |
| Embeddings (new) | Gemini embedding API, via the existing `google-genai` client — no separate dependency |

## Structural Seed

```text
backend/
  routes/
    sessions.py            # new: POST /sessions, session header validation (AD-6)
    chat.py                 # existing, extended: emits text|component|error events (AD-3)
  services/
    session.py              # new: session lifecycle — create, sweep, staleness check (AD-6, AD-7)
  stores/
    catalog_store.py        # existing db.py access, formalized under the stores/ boundary (AD-1)
    session_store.py        # new: reads/writes user_data.db (AD-1, AD-6, AD-7)
    requirement_store.py    # new: read-only ChromaDB queries against database/chroma_store/ (AD-1, AD-10, AD-13)
  rules/
    conflicts.py            # narrowed scope: schedule-conflict detection + course-set construction only (AD-8)
    attribution.py          # double-counting dedupe over (course, program, requirement_line) tuples (AD-9)
  llm/
    gemini_client.py        # existing seam, extended to cover embeddings (AD-5, AD-11)
database/
  course_advising.db        # existing — structured catalog/section/prerequisite data
  user_data.db               # existing — session + profile + shortlist + course-set state
  chroma_store/              # new — ChromaDB PersistentClient directory, embeddings of scraped requirement pages (AD-10, AD-13)
```

```mermaid
graph LR
  client["React Client"] <--> backend["FastAPI Backend"]
  backend <--> catalog_db[("course_advising.db")]
  backend <--> user_db[("user_data.db")]
  backend <--> req_db[("database/chroma_store/")]
  backend <--> gemini["Gemini API (chat + embeddings)"]
```

## Capability → Architecture Map

| Capability / Area | Lives in | Governed by |
| --- | --- | --- |
| Feature 1 — Intake & Profile | `routes/sessions.py`, `services/session.py`, `stores/session_store.py` | AD-6, AD-7, AD-1 |
| Feature 2 — Degree Progress | `stores/requirement_store.py`, `rules/attribution.py`, `llm/` (RAG orchestration) | AD-10, AD-11, AD-9, AD-13 |
| Feature 3 — Course & Term Catalog Lookup | `stores/catalog_store.py` | AD-1 (structured-only, no vector DB per PRD Key Decisions) |
| Feature 4 — Prerequisite Eligibility Checking | `stores/catalog_store.py` (`course_prerequisites.enforced_text`), `llm/` (free-text interpretation only — no vector DB, same structured-only reality as Feature 3) | AD-1, AD-5 |
| Feature 5 — Conversational Advisor | `routes/chat.py`, `services/chat.py`, `llm/gemini_client.py` | AD-3, AD-5, AD-2 |
| Feature 6 — Course Recommendations & Shortlist (incl. FR-28a's student-initiated lookup-and-add) | display tools in `llm/` (never `routes/chat.py` — routes/ only wires the stream, per the Design Paradigm), `stores/catalog_store.py`, `stores/session_store.py` | AD-2, AD-3, AD-4 |
| Feature 7 — Course Set Builder | `rules/conflicts.py` | AD-8, AD-4 |
| Feature 8 — Advising Report Export | client-side only (no backend module) | AD-12 |
| Feature 9 — Structured Requirement & Prerequisite Data | `stores/requirement_store.py` + its own ingestion/refresh pipeline | AD-13, AD-10, AD-11 |

## Deferred

- **Config/secrets management.** The env-var surface is growing (`API_KEY`, `MODEL`, now `SESSION_IDLE_MINUTES`, plus whatever ChromaDB/embedding config is needed) with no stated convention for how it's documented or validated at startup. No AD here because no divergence was identified yet — named so it isn't silently skipped, not because it's decided.
- **Logging/observability.** Not addressed at all this run — no convention for what gets logged, at what level, or where. Same status as config/secrets: an open dimension, not a silent gap.
- **Vite version.** The spine's Stack table pins Vite 7 (verified-current in the existing `client/package.json`); a review surfaced that Vite 8 (a major architectural shift — new Rolldown bundler) released March 2026 and is now at 8.1. Upgrading touches already-working client code outside this architecture run's scope — the team should decide whether to upgrade, not have it decided here by default.
- **TypeScript and Tailwind CSS versions.** Same treatment as Vite, flagged for the same reason (a version-check review surfaced it, not decided here): the Stack table pins TypeScript 5.9 and Tailwind CSS 3, each one major version behind a long-GA successor (TypeScript 6.0, March 2026; Tailwind 4.0, January 2025). Neither was in scope for this Update's AD-10 reversal — named here only so the gap isn't silently inconsistent with how Vite 8 was handled.
- **Testing strategy for RAG-based progress/prerequisites.** The PRD's own `[NOTE FOR PM]` flags that outputs aren't guaranteed identical run to run once reasoning is retrieval-augmented, and that testing likely needs to shift toward evaluation-style spot-checks against an expected-answer set rather than exact-match assertions. Flagged for architecture by the PRD; not resolved in this run.
- **System prompt rewrite.** Replacing "General conversation is welcome" with advising-only scope per FR-18/AR-16 is a concrete follow-up edit to `llm/gemini_client.py`, not an architectural invariant — no AD was written for it.
- **Deployment/hosting target.** Still local-first per the existing adopted convention; no production host has been decided.
- **NFR-8/NFR-9 visual-design specifics.** Explicitly deferred to UX/frontend by the PRD itself (interface feel, consistent visual design across chat/cards/panel/calendar/report) — not this architecture's job.
- **NFR-1 (1-second loading indicator).** A frontend/UX implementation detail, not an architectural invariant — no backend contract depends on it, and nothing here would let two units build it incompatibly. Deferred for the same reason as NFR-8/9, named explicitly rather than left silent.
