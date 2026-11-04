---
name: 'CS440 Course Advisor'
type: architecture-spine
purpose: build-substrate
altitude: feature
paradigm: 'Plain layered backend (routes/ -> services/ -> llm/ + rules/ + stores/)'
scope: 'CS440 Course Advisor (whole product, brownfield) — driven by prd-cs440-2026-10-19'
status: final
created: '2026-10-19'
updated: '2026-10-22'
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
- **stores/** — the only modules allowed to touch SQL persistence: `catalog_store.py`, `session_store.py` (AD-1). The requirement-knowledge/vector pipeline (`server/services/program_requirements.py` + `scripts/chroma_knowledge.py`) is a separate, already-adequate boundary — see AD-1's amendment, AD-10.

## Invariants & Rules

### AD-1 — stores/ boundary rule

- **Binds:** SQL persistence access for Features 1, 3, 4, 6, 7, 8 — `course_advising.db` and `user_data.db` specifically
- **Prevents:** SQL queries creeping into routes/, services/, llm/, or rules/ — persistence logic scattering as the module surface grows from one database to two
- **Rule:** Only modules under `server/stores/` may open a connection to `course_advising.db` or `user_data.db`. `catalog_store.py` is the sole reader of `course_advising.db`; `session_store.py` is the sole reader/writer of `user_data.db`. Every other layer calls through a store function, never a raw connection.
- **Not yet true in the code — this is a migration, not a formalization.** `server/db.py` today only centralizes *connection-opening* (`connect_readonly`); the actual SQL lives directly inside `server/services/course_lookup.py` and `server/services/term_lookup.py`. Adopting this AD requires moving that existing SQL into a new `catalog_store.py` before any new feature work builds on top of it.
- **[AMENDED at this Update] Explicitly excludes the requirement-knowledge/vector pipeline** (Feature 9 — ChromaDB via `knowledge/chroma/`, AD-10/AD-13). That pipeline is real, shipped code with its own already-adequate boundary — a single read-only `server/services/program_requirements.py` wrapper plus a single offline writer (`scripts/chroma_knowledge.py`, invoked only by its own `main()`) — directly paralleling `build_db.py`'s existing precedent for `course_advising.db`. Forcing it into a `stores/` rename would be bureaucratic relabeling, not a real fix, so it is ratified as its own convention rather than migrated under this AD.

### AD-2 — A-by-reference component hydration

- **Binds:** Feature 5 (Conversational Advisor), Feature 6 (Course Recommendations & Shortlist), Feature 7 (Course Set Builder); FR-19, FR-20, FR-28a
- **Prevents:** the LLM authoring any displayed fact (course title, section time, progress status) directly into a component's props — a fabrication path that matters more now that Degree Progress is RAG-based rather than deterministic
- **Rule:** Every display-tool call passes IDs/keys only (course_id, section class_number, requirement_line id); the backend hydrates all rendered fields from stores/ before emitting the component event. No tool may place a free-text display value the model generated into a props object. This applies equally to FR-28a's student-initiated lookup-and-add card: resolving the student's search to a `course_id`/section and hydrating it is the same `catalog_store.py` path Feature 6's suggested cards already use, not a lighter-weight client-only affordance that fabricates placeholder section/eligibility text for a card the student searched for themselves.
- **[ADOPTED]** — carried from the Oct-7 spine unchanged.

### AD-3 — /chat stream protocol

- **Binds:** Feature 5, Feature 6, Feature 7, Feature 8 (anything rendered inline in chat)
- **Prevents:** ad hoc, per-feature event shapes; a client that must special-case each new component type instead of resolving it through one registry
- **Rule:** The `/chat` NDJSON stream carries exactly three event types: `text`, `component`, `error`. A component event is `{type: "component", component: <registered name>, props: {...}}`. Each component type gets one dedicated backend display tool (`show_course_cards`, `show_progress`, `show_course_set`, …), one backend pydantic props model, one matching client TS type, and one registry entry; the client ignores any component name it doesn't recognize rather than erroring. The backend registry is the single dict in `server/components/registry.py` (component name → pydantic model); the client registry is the single map in `client/src/chat/components/registry.ts` (component name → renderer). No other file may define a second registry — a builder adding a component type edits these two files, never invents a parallel lookup.
- **[ADOPTED]** — carried from the Oct-7 spine unchanged.

### AD-4 — Single mutation path per action

- **Binds:** FR-4 (profile edits), FR-25/26/27 (feedback marks & shortlist), FR-29 (ranking), FR-35 (finalize course set)
- **Prevents:** two entry points (e.g. a chat tool and a REST route) independently writing the same piece of session state and drifting out of sync on validation or side effects
- **Rule:** Each state-mutating student action has exactly one services/ function that performs the write; every entry point that can trigger that action calls through that same function rather than touching stores/ directly or re-implementing the mutation inline. That function lives in one `server/services/<feature>.py` module named for the Feature it belongs to (e.g. `services/shortlist.py` for feedback marks, `services/course_set.py` for ranking/finalize) — a new entry point for an existing action imports the existing function from that module; it never creates a second one because it couldn't find the first.

### AD-5 — LLM provider seam isolation

- **Binds:** chat-completion/tool-loop calls only (not embeddings — see AD-11, which decoupled from this seam entirely at this Update)
- **Prevents:** any provider's SDK-specific types/calls leaking into services/, routes/, or rules/, which would turn adding/swapping a provider into a cross-cutting rewrite instead of a seam swap
- **Rule:** All chat-completion provider calls stay behind `server/llm/`; services/ call them through a provider-agnostic interface, never importing a provider SDK directly. **[AMENDED at this Update — extended, not reversed]** — a second real provider has shipped: `server/llm/provider.py` selects between `server/llm/gemini_client.py` and `server/llm/openrouter_client.py` via the `LLM_PROVIDER` env var (`"gemini"` default, `"openrouter"` the other valid value; anything else raises). This is AD-5's own goal working as intended — ratified, not a new decision. Both clients must import `TOOL_DECLARATIONS`, `execute_tool`, and `split_display` from the single shared `server/llm/tools.py` rather than each defining its own tool schema/execution — confirmed both already do this; it is what keeps the two providers' tool-calling behavior from silently diverging, and the same rule binds any future third provider.
- **[ADOPTED]** — `gemini_client.py` already isolated chat/tool-loop usage from the start; `openrouter_client.py` (new) follows the identical seam.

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
- **Rule:** `server/rules/` contains only schedule-conflict detection and course-set construction. No module under rules/ imports a DB driver, the genai SDK, or FastAPI. Every function in rules/ must be exercisable from a synthetic student profile with no live DB connection and no API key.

### AD-9 — Double-counting enforcement

- **Binds:** FR-5b (double-counting policy), FR-19 (no fabrication)
- **Prevents:** the double-counting policy being enforced only by prompting the model to "remember" the rule — a soft constraint the RAG pivot makes riskier to trust, since progress reasoning is retrieval-based rather than deterministic
- **Rule:** Progress reasoning returns structured attribution tuples as its unit of output, never free prose — shape fixed as `{course: {course_id, code}, program: str, requirement_line: str}`, matching the `(course_id, code)` course identity already used by `course_advising.db` (Consistency Conventions). This is the only shape any caller may construct or consume; `llm/` is responsible for coercing the model's tool-call response into exactly this shape before it reaches `rules/`. A deterministic dedupe function in `rules/attribution.py` applies the within-program no-double-count rule to those tuples before the progress panel renders; a course may still satisfy one major/minor line and one gen-ed/graduation line simultaneously (cross-category double-counting remains allowed).
- **[GAP confirmed at this Update — real work, not yet assigned to a module, flagged before Feature 2 gets built on top of AD-10's retrieval path.]** This rule assumed each retrieved passage maps cleanly to one `requirement_line` and names its courses explicitly. Neither is true of what's actually indexed: `scripts/prepare_cs_program_knowledge.py` produces one whole-section passage per program (e.g. one passage for "Computer Science Major, BS," spanning its entire requirement list, naming several courses in prose) — not one passage per requirement line, and not with per-course metadata. Turning that into `{course, program, requirement_line}` tuples requires a real course-identity-extraction step (parsing which specific courses a prose passage names, then validating each against `course_advising.db`) that no module currently owns — "coercing the model's tool-call response" undersells what this is. Two further confirmed gaps feeding into it: (1) `search_program_requirements()` (`server/services/program_requirements.py`) currently **strips the ChromaDB `id`** from every match before returning it, even though AD-10's Record-shape rule says a future `requirement_line` key should reuse that same `id` — the one sanctioned read path cannot currently produce what this AD needs, and must be widened (return `id` alongside `text`/`title`/`degree`/`program_type`) before Feature 2 can consume it. (2) The passage metadata has no stable `program_id` field (only `title`/`degree`/`program_type`) — this AD's `program: str` has no canonical source field yet; whoever builds Feature 2 must add one (to the passage metadata, not invent a second, differently-sourced "program" string) rather than let display and dedupe code each pick a different field and silently disagree on "same program."

### AD-10 — Vector database: ChromaDB

- **Binds:** Feature 2 (Degree Progress), Feature 9 (Structured Requirement & Prerequisite Data); FR-7, FR-39, FR-40
- **Prevents:** per-caller drift on how the vector store is opened, where its data lives, and what counts as "no match" — each would otherwise be re-decided ad hoc as new callers are added
- **Rule:** Requirement-content retrieval runs against ChromaDB (PyPI package `chromadb`), via a `PersistentClient` pointed at `knowledge/chroma/` (AD-13) — embedded/local, no separate server process, consistent with this project's local-first convention. **[RATIFIED at this Update]** — this AD previously named `database/chroma_store/` and a `stores/requirement_store.py` module that were never built; the team instead shipped `scripts/chroma_knowledge.py` (the collection owner — opens the client, creates/upserts/queries the collection) read by `server/services/program_requirements.py` (a thin, read-only wrapper: `search_program_requirements()`, docstring-asserts "never writes to it"). That real shape is ratified here rather than forced into the originally-invented path — see AD-1's amendment for why. The scrape/embed/index pipeline (invoked via `scripts/chroma_knowledge.py`'s own `main()`) is the one other code path allowed to write this store — same exception `build_db.py` already has for `course_advising.db` — but never concurrently with a live backend process holding it open (see concurrency rule below).
  - **Distribution — not yet pinned, this is a live gap, not a formalization.** `knowledge/requirements.txt` currently lists `chromadb` and `nomic[local]` with no version pin at all (confirmed). `1.5.9` is `chromadb`'s latest as of the last check (no release since May 2026, so don't assume a frequent cadence will self-correct a stale/unpinned install) — requires Python ≥3.9. Pin both before this ships any further.
  - **Security — never run ChromaDB's server mode.** Use `PersistentClient` only; never `chroma run` / `HttpClient`, and never pass `trust_remote_code=True` to any embedding-function config. CVE-2026-45829 ("ChromaToast," CVSS 10, pre-auth RCE) lets a malicious model reference execute code on ChromaDB's HTTP collections-creation endpoint *before* auth runs — unpatched as of the last check. This project's embedded/no-server design is not vulnerable by construction (no listening port), but that protection only holds as long as nothing ever starts ChromaDB's server.
  - **Concurrency — single writer/reader process, and this is a live bug today, not a future risk.** `PersistentClient` is not safe for concurrent multi-process access against the same on-disk path. The backend must run as a single uvicorn worker process against `knowledge/chroma/` (no `--workers > 1`). **Confirmed live and already wired in**: `search_program_requirements` (`server/services/program_requirements.py`) is imported and dispatched from `server/llm/tools.py`, and `server/llm/prompt.py`'s system instruction explicitly tells the model to call it — this landed 2026-10-20, *before* this spine's own prior "not yet integrated" framing was written (that framing trusted `knowledge/rag-pipeline.md`'s prose instead of grepping the actual tool-dispatch code, and was wrong). `scripts/chroma_knowledge.py`'s `search()`/`open_collection()` open a brand-new `PersistentClient` on every call (`collection=None` default, never overridden by `program_requirements.py`) — so today, every live chat turn that triggers this tool reopens a `PersistentClient` against the same path. This must be fixed now (one cached, module-level collection handle, opened once) — not deferred to "before integration," since integration has already happened. The ingestion pipeline must not run while any backend process holds this store open — refresh procedure is: stop the backend, run ingestion, restart.
  - **Collection identity.** Exactly one collection name — `COLLECTION = "cs-programs"`, a module-level constant in `scripts/chroma_knowledge.py`, imported by both the read path and the ingestion pipeline, never a literal re-typed in a second place. `get_or_create_collection` fails silently (returns an empty collection) on a name mismatch rather than erroring, so a typo or drift here degrades every query into a false "no match" with no exception raised — the shared constant is what prevents that.
  - **Distance metric.** The collection is already created with an explicit `metadata={"hnsw:space": "cosine"}` in `open_collection()` — confirmed, never left at Chroma's implicit default — and must never change without a full re-ingestion, since FR-40's confidence threshold is a raw similarity-score constant that only means the same thing run to run if the distance space never silently drifts.
  - **Embedding-function safety — adopt this real, stronger-than-planned pattern.** The collection is created with a registered `SuppliedVectors` `EmbeddingFunction` (in `scripts/chroma_knowledge.py`) whose `__call__` raises `RuntimeError` if ChromaDB ever tries to embed internally — every caller is forced to pass Nomic vectors in explicitly (AD-11). This is a better, code-enforced version of "never let the embedding step drift silently" than a convention alone would give, and should be the adopted pattern for any future ChromaDB collection this project adds.
  - **Record shape.** The passage `id` (a string set when passages are prepared, e.g. by `scripts/prepare_cs_program_knowledge.py`) is the ChromaDB record's one required, unique identifier; program/title/source context lives in `metadata`. Whatever a future `requirement_line`-style stable key needs (FR-41 traceability, AD-9's dedupe) must reuse this same `id`, not a second parallel identifier scheme.
  - **FR-40's confidence threshold** (the similarity-score cutoff below which a vector query counts as "no match," feeding FR-8a) is **not yet implemented, and this is a live gap** since the retrieval path is already in production (see concurrency note above) — confirmed: `search()` returns whatever ChromaDB's `query()` ranks nearest, with no cutoff applied, so a question with no genuinely relevant passage still gets an answer built from the nearest (irrelevant) one. This must be added now as one constant, defined once alongside `scripts/chroma_knowledge.py` (or `program_requirements.py`, whichever ends up owning the read path) — not re-decided per caller.

### AD-11 — Embedding source: Nomic, running locally

- **Binds:** Feature 9, FR-39
- **Prevents:** a future caller assuming embeddings go through the Gemini/OpenRouter chat seam (AD-5) or require network access/an API key — neither is true
- **Rule:** Requirement-page embeddings are generated via Nomic (`nomic-embed-text-v1.5`, PyPI package `nomic[local]`), run with `inference_mode="local"` in `scripts/embed_knowledge.py` — genuinely local inference, no API call, no API key. **[REVERSED at this Update]** — this AD previously specified Gemini's embedding API via the `google-genai` client; the team instead shipped Nomic. This decouples embeddings from AD-5's provider seam entirely: Nomic has no chat-completion role and isn't behind `server/llm/` — it's invoked directly from `scripts/`, the same offline-tooling location as `scripts/chroma_knowledge.py`. Passages use `task_type="search_document"`; a live query must use `task_type="search_query"` (confirmed: `embed_query()` already does this) — using the wrong task type for either side silently degrades retrieval quality without erroring, so any new caller must preserve this asymmetry rather than using one task type for both.

### AD-12 — PDF export is entirely client-side

- **Binds:** Feature 8 (Advising Report Export); FR-36, NFR-3
- **Prevents:** the backend becoming a second place session data must be handled correctly after the session ends, and a new backend PDF-generation dependency
- **Rule:** The advising-report PDF is generated in the browser via a JS PDF library, built from component props already hydrated to the client (AD-2). The backend has no export route, endpoint, or PDF dependency; NFR-3 (nothing outlives the session but the PDF) is satisfied structurally, not by convention.

### AD-13 — Requirement knowledge lives in its own top-level `knowledge/` + `scripts/` tree, separate from `database/`

- **Binds:** Feature 9; FR-39, FR-41
- **Prevents:** folding vector/knowledge content into `database/` (where `course_advising.db`/`user_data.db` live) or scattering its offline tooling across the backend tree — this is a shared/official, independently-refreshed content source on a different lifecycle (catalog builds, session churn) from both
- **Rule:** ChromaDB's (AD-10) persistent store lives at `knowledge/chroma/`. **[AMENDED at this Update]** — previously specified as `database/chroma_store/`, a path never built; the team instead organized this as its own top-level tree: `knowledge/` holds source snapshots, prepared passage JSONL, and the embeddings output, while `scripts/` holds the offline pipeline (`prepare_*_knowledge.py` per department, `embed_knowledge.py`, `chroma_knowledge.py`). This is ratified as the adopted convention — it already cleanly separates "official content + its refresh tooling" from both `database/` and `server/`, which is the real property this AD protects. Read access from the running backend goes through `server/services/program_requirements.py` (AD-1, AD-10) — not a `stores/` module. The knowledge pipeline runs only while no backend process holds the ChromaDB store open (AD-10's concurrency rule), never concurrently. ChromaDB's on-disk format has no documented cross-version stability guarantee; tolerable because the store is a fully rebuildable artifact of the ingestion pipeline (re-run it after any ChromaDB upgrade) — nothing here is hand-authored or irreplaceable.
- **Known coverage gap (not an architecture question, flagged for project status):** only the CS department's BA/BS/minor passages are prepared and indexed so far (`scripts/prepare_cs_program_knowledge.py` is the only per-department script that exists; `knowledge/programs/README.md` documents the one-file-per-department convention for the rest). FR-39 requires all majors/minors from day one — this is the PRD's already-logged `[RISK]` under §4.9 materializing in practice, not a new architectural finding.
- **Correction (confirmed live, not "offline-only" in practice):** `scripts/` is organized as offline tooling, but `server/services/program_requirements.py` has a hard runtime `import` into `scripts/chroma_knowledge.py` (→ `scripts/embed_knowledge.py`), executed on every live chat turn that calls `search_program_requirements` (confirmed already wired in — see AD-10's concurrency note). `scripts/` is therefore not safely refactorable in isolation the way "offline tooling" implies; a signature change to `search()`/`open_collection()` made purely for the offline pipeline's convenience breaks the live backend import with no compile-time warning (Python has no interface contract here). Treat `scripts/chroma_knowledge.py`'s `search()` function signature as a de facto public API of the live backend, not an internal implementation detail of the offline pipeline, until/unless Feature 2's build moves the read path behind a real `stores/`-style module.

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
  services --> program_requirements["program_requirements.py"]
  stores --> catalog_store["catalog_store.py"]
  stores --> session_store["session_store.py"]
  catalog_store --> course_advising_db[("course_advising.db")]
  session_store --> user_data_db[("user_data.db")]
  program_requirements --> chroma_knowledge["scripts/chroma_knowledge.py"]
  chroma_knowledge --> chroma_store[("knowledge/chroma/")]
```

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming (entities, vocabulary) | Canonical terms per PRD §3 Glossary: Student, Course, Section, Session, Intake, Profile, Progress panel, Shortlist, Course set, Candidate, Advising report. Requirement status is one of `met` / `in progress` / `not met` — **not** `outstanding` (brownfield-constraint correction from the Oct-7 spine). |
| Feedback marks | Exactly three values: `not_for_me` / `interested` / `definitely_taking` (internal/enum values); UI copy renders "not interested" / "interested" / "definitely taking" per FR-25. No fourth action. |
| Data & formats (ids, keys) | A course is identified by `(course_id, code)`; a section is identified by `(term, class_number)` — both per the existing `course_advising.db` schema conventions, reused rather than re-derived for `session_store.py`. A requirement-knowledge passage is identified by its `id` field in ChromaDB (AD-10) — a separate identifier scheme, not forced into the course/section shape. |
| State & error handling | Tools/service functions return status envelopes (e.g. `{status: "ok"|"error", ...}`); they never raise past the service boundary. Any user-visible error is a short, plain-language message — no stack traces, API errors, or internal identifiers (FR-21, NFR-6, NFR-8). |

## Stack

| Name | Version |
| --- | --- |
| FastAPI | `fastapi<1` |
| ASGI server | `uvicorn` |
| Gemini client (chat) | `google-genai>=2,<3` |
| OpenRouter client (new) | `httpx` (raw HTTP, no dedicated SDK); second chat provider behind AD-5's seam, selected via `LLM_PROVIDER=openrouter` |
| React | 19 |
| Vite | 7 |
| TypeScript | 5.9 |
| Tailwind CSS | 3 |
| framer-motion | 12 |
| ChromaDB | `chromadb`, `1.5.9` as of last check — no release since May 2026, re-verify against PyPI before bumping, don't assume cadence. Requires Python ≥3.9. See AD-10. |
| Nomic embeddings | `nomic[local]` — local inference, no API key. **[REPLACES Gemini embedding API]** — the prior spine specified Gemini embeddings; see AD-11. |

## Structural Seed

```text
server/                     # renamed from backend/ since the prior spine draft
  routes/
    sessions.py            # new: POST /sessions, session header validation (AD-6)
    chat.py                 # existing; still only emits text|error (AD-3's component event not yet built)
    courses.py              # existing — course/term lookup route
  services/
    session.py              # new: session lifecycle — create, sweep, staleness check (AD-6, AD-7)
    chat.py                 # existing — chat orchestration
    course_lookup.py        # existing — raw SQL still lives here (AD-1: not yet migrated)
    term_lookup.py           # existing — raw SQL still lives here (AD-1: not yet migrated)
    course_search.py         # existing
    course_cards.py          # existing
    program_requirements.py  # existing — thin, read-only wrapper over scripts/chroma_knowledge.py (AD-1, AD-10)
  stores/
    catalog_store.py        # not yet built — target for the AD-1 migration
    session_store.py        # new: reads/writes user_data.db (AD-1, AD-6, AD-7)
  rules/
    conflicts.py            # not yet built — narrowed scope: schedule-conflict detection + course-set construction only (AD-8)
    attribution.py          # not yet built — double-counting dedupe over (course, program, requirement_line) tuples (AD-9)
  llm/
    gemini_client.py         # existing — one of two chat providers (AD-5)
    openrouter_client.py     # existing — the other chat provider (AD-5)
    provider.py              # existing — LLM_PROVIDER env-var switch between the two (AD-5)
    tools.py                 # existing — single shared TOOL_DECLARATIONS/execute_tool/split_display source (AD-5)
    prompt.py                # existing — SYSTEM_INSTRUCTION, MAX_TOOL_CALLS
database/
  course_advising.db        # existing — structured catalog/section/prerequisite data
  user_data.db               # existing — session + profile + shortlist + course-set state
knowledge/                  # new top-level tree, not under database/ or server/ (AD-13)
  programs/                 # prepared per-department passage JSONL (only computer-science.jsonl exists so far)
  snapshots/                # source page snapshots
  chroma/                   # ChromaDB PersistentClient directory (AD-10)
scripts/                    # new top-level tree — offline knowledge-pipeline tooling (AD-13)
  prepare_cs_program_knowledge.py   # only per-department prep script that exists so far
  embed_knowledge.py        # Nomic local embedding (AD-11)
  chroma_knowledge.py       # collection owner: open/index/search (AD-10)
```

```mermaid
graph LR
  client["React Client"] <--> backend["FastAPI Backend (server/)"]
  backend <--> catalog_db[("course_advising.db")]
  backend <--> user_db[("user_data.db")]
  backend <--> req_db[("knowledge/chroma/")]
  backend <--> gemini["Gemini API (chat)"]
  backend <--> openrouter["OpenRouter API (chat, alt. provider)"]
```

## Capability → Architecture Map

| Capability / Area | Lives in | Governed by |
| --- | --- | --- |
| Feature 1 — Intake & Profile | `routes/sessions.py`, `services/session.py`, `stores/session_store.py` | AD-6, AD-7, AD-1 |
| Feature 2 — Degree Progress | `services/program_requirements.py`, `scripts/chroma_knowledge.py`, `rules/attribution.py` | AD-10, AD-11, AD-9, AD-13 |
| Feature 3 — Course & Term Catalog Lookup | `services/course_lookup.py`, `services/term_lookup.py` (target: `stores/catalog_store.py`) | AD-1 (structured-only, no vector DB per PRD Key Decisions) |
| Feature 4 — Prerequisite Eligibility Checking | `services/course_lookup.py` (`course_prerequisites.enforced_text`), `llm/` (free-text interpretation only — no vector DB, same structured-only reality as Feature 3) | AD-1, AD-5 |
| Feature 5 — Conversational Advisor | `routes/chat.py`, `services/chat.py`, `llm/provider.py`, `llm/gemini_client.py`, `llm/openrouter_client.py`, `llm/tools.py` | AD-3, AD-5, AD-2 |
| Feature 6 — Course Recommendations & Shortlist (incl. FR-28a's student-initiated lookup-and-add) | display tools in `llm/` (never `routes/chat.py` — routes/ only wires the stream, per the Design Paradigm), `services/catalog lookup`, `stores/session_store.py` | AD-2, AD-3, AD-4 |
| Feature 7 — Course Set Builder | `rules/conflicts.py` (not yet built) | AD-8, AD-4 |
| Feature 8 — Advising Report Export | client-side only (no backend module) | AD-12 |
| Feature 9 — Structured Requirement & Prerequisite Data | `knowledge/` + `scripts/` (ingestion/refresh pipeline), read via `services/program_requirements.py` | AD-13, AD-10, AD-11 |

## Deferred

- **Config/secrets management.** The env-var surface is growing: `API_KEY`, `MODEL`, `SESSION_IDLE_MINUTES`, and now `LLM_PROVIDER`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` (AD-5) — with no stated convention for how any of it is documented or validated at startup (an invalid `LLM_PROVIDER` value currently only fails at first request, inside `provider.py`'s `if/elif`, not at startup). No AD here because no divergence was identified yet — named so it isn't silently skipped, not because it's decided.
- **Chunking strategy for the knowledge pipeline (ties to AD-9's extraction gap, AD-13).** Passages are currently whole-section (one passage per program spans its entire requirement list) — the professor has recommended exploring sliding-window chunking with overlap instead, which would also likely ease AD-9's course-identity-extraction problem (smaller, more targeted chunks are easier to attribute to specific courses than a whole-section passage). Chunk size and overlap are not yet chosen; this needs real experimentation before being pinned as an AD.
- **Retrieval top-k and "nothing relevant" policy (ties directly to AD-10/FR-40's already-flagged gap).** `MAX_RESULTS = 3` is hardcoded in `server/services/program_requirements.py` with no stated rationale — the professor has flagged this as unresolved: how many passages to retrieve, and what the system does when none are genuinely relevant (distinct from, but related to, FR-40's confidence threshold, which decides relevance; this decides volume). Needs experimentation, not an invented number.
- **Model inference parameters (temperature, top-p, top-k) are unpinned for both chat providers.** Neither `gemini_client.py` nor `openrouter_client.py` sets these — each falls through to provider defaults, which could differ between Gemini and OpenRouter in ways that matter (the professor has suggested experimenting with these, e.g. via a tool like Linc, rather than shipping on defaults). Once tuned, these should be pinned once (per AD-5's seam) rather than left to diverge per-provider.
- **Two live bugs in the already-wired RAG retrieval path, not yet fixed.** `program_requirements.search_program_requirements()` is already called from `server/llm/tools.py`/`prompt.py` (confirmed — the team's own `knowledge/rag-pipeline.md` said this was still pending, but that was stale by the time this spine was re-checked). (1) Cache a single collection handle instead of opening a fresh `PersistentClient` per call (AD-10's concurrency note) — every live chat turn using this tool currently reopens one. (2) Implement FR-40's confidence threshold, which doesn't exist yet (AD-10) — every query currently returns its nearest matches regardless of relevance.
- **Logging/observability.** Not addressed at all this run — no convention for what gets logged, at what level, or where. Same status as config/secrets: an open dimension, not a silent gap.
- **Vite version.** The spine's Stack table pins Vite 7 (verified-current in the existing `client/package.json`); a review surfaced that Vite 8 (a major architectural shift — new Rolldown bundler) released March 2026 and is now at 8.1. Upgrading touches already-working client code outside this architecture run's scope — the team should decide whether to upgrade, not have it decided here by default.
- **TypeScript and Tailwind CSS versions.** Same treatment as Vite, flagged for the same reason (a version-check review surfaced it, not decided here): the Stack table pins TypeScript 5.9 and Tailwind CSS 3, each one major version behind a long-GA successor (TypeScript 6.0, March 2026; Tailwind 4.0, January 2025). Neither was in scope for this Update's AD-10 reversal — named here only so the gap isn't silently inconsistent with how Vite 8 was handled.
- **Testing strategy for RAG-based progress/prerequisites.** The PRD's own `[NOTE FOR PM]` flags that outputs aren't guaranteed identical run to run once reasoning is retrieval-augmented, and that testing likely needs to shift toward evaluation-style spot-checks against an expected-answer set rather than exact-match assertions. Flagged for architecture by the PRD; not resolved in this run.
- **System prompt rewrite.** Replacing "General conversation is welcome" with advising-only scope per FR-18/AR-16 is a concrete follow-up edit to `llm/gemini_client.py`, not an architectural invariant — no AD was written for it.
- **Deployment/hosting target.** Still local-first per the existing adopted convention; no production host has been decided.
- **NFR-8/NFR-9 visual-design specifics.** Explicitly deferred to UX/frontend by the PRD itself (interface feel, consistent visual design across chat/cards/panel/calendar/report) — not this architecture's job.
- **NFR-1 (1-second loading indicator).** A frontend/UX implementation detail, not an architectural invariant — no backend contract depends on it, and nothing here would let two units build it incompatibly. Deferred for the same reason as NFR-8/9, named explicitly rather than left silent.
