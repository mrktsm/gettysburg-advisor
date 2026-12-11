---
name: 'CS440 Course Advisor'
paradigm: 'Plain layered backend (routes/ -> services/ -> llm/ + rules/ + stores/)'
scope: 'CS440 Course Advisor (whole product)'
status: final
created: '2026-10-19'
updated: '2026-10-22'
---

# Architecture — CS440 Course Advisor

## Design Paradigm

Plain layered backend, derived directly from the existing code:

- **routes/** — FastAPI route handlers. Validate requests (pydantic), translate HTTP in/out, and call exactly one services/ function per action. Never touch persistence, the LLM SDK, or rules/ directly.
- **services/** — orchestration. No HTTP-specific objects, no raw SQL, no genai SDK imports. Calls llm/, rules/, and stores/ to do the actual work.
- **llm/** — the one seam where the Gemini SDK (google-genai) is imported. Isolates the manual tool loop and now embeddings behind a provider-agnostic interface.
- **rules/** — pure, deterministic functions only. No SQL, no LLM, no FastAPI imports. Narrowed this run to schedule-conflict detection and course-set construction (was a broader requirement-evaluator before the vector-DB pivot).
- **stores/** — the only modules allowed to touch SQL persistence: `catalog_store.py` (`course_advising.db`), `session_store.py` (`user_data.db`), `requirement_store.py` (`requirements.db`) (AD-1). The general-knowledge vector pipeline (`scripts/index_knowledge.py` + `server/services/knowledge_search.py`) is a separate, parallel boundary for a different storage kind (vector/document, not SQL) — see AD-10, AD-13.

## Invariants & Rules

### AD-1 — stores/ boundary rule

- **Binds:** SQL persistence access for every feature — `course_advising.db`, `user_data.db`, and `requirements.db` specifically
- **Prevents:** SQL queries creeping into routes/, services/, llm/, or rules/ — persistence logic scattering as the module surface grows across three databases
- **Rule:** Only modules under `server/stores/` may open a connection to `course_advising.db`, `user_data.db`, or `requirements.db`. `catalog_store.py` is the sole reader of `course_advising.db`; `session_store.py` is the sole reader/writer of `user_data.db`; `requirement_store.py` is the sole reader of `requirements.db` (and resolves a requirement line's real satisfying-course codes against `course_advising.db`, via a second, separate connection — never an in-SQL `ATTACH`). Every other layer calls through a store function, never a raw connection.
- **Note:** `catalog_store.py` holds all SQL for `course_advising.db`, and the requirement-knowledge pipeline is a real, deterministic SQL store too (`requirements.db`, read via `requirement_store.py`) rather than a vector-DB design. The general-knowledge vector pipeline (`scripts/index_knowledge.py` + `server/services/knowledge_search.py`, backing the `search_knowledge` tool) remains outside this AD on purpose — it's a different storage kind (vector/document, not SQL) with its own boundary; see AD-10, AD-13.

### AD-2 — A-by-reference component hydration

- **Binds:** Feature 5 (Conversational Advisor), Feature 6/7 (Course Recommendations & Plan); FR-19, FR-20, FR-28a
- **Prevents:** the LLM authoring any displayed fact (course title, section time, progress status) directly into a component's props — a fabrication path that matters regardless of whether the underlying data came from the deterministic degree-progress store or the general-knowledge vector search
- **Rule:** Every display-tool call passes IDs/keys only (course_id, section class_number, requirement_line id); the backend hydrates all rendered fields from stores/ before emitting the component event. No tool may place a free-text display value the model generated into a props object. This applies equally to FR-28a's student-initiated lookup-and-add card: resolving the student's search to a `course_id`/section and hydrating it is the same `catalog_store.py` path Feature 6's suggested cards already use, not a lighter-weight client-only affordance that fabricates placeholder section/eligibility text for a card the student searched for themselves.
### AD-3 — /chat stream protocol

- **Binds:** Feature 5, Feature 6, Feature 7, Feature 8 (anything rendered inline in chat)
- **Prevents:** ad hoc, per-feature event shapes; a client that must special-case each new component type instead of resolving it through a shared tool-dispatch path
- **Rule:** The `/chat` NDJSON stream carries `text`, `error`, and `context` events — no generic `component` event type was built, and there is no `server/components/registry.py` or `client/src/chat/components/registry.ts` registry pair. Instead, each display tool is its own named tool in the shared `server/llm/tools.py` roster, dispatched identically by both chat providers (AD-5): `lookup_course`, `lookup_term`, `lookup_program`, `search_courses`, `show_courses` (a batch of recommended course cards), `show_course_card` (exactly one course card, for a single-course lookup/interest question), `add_to_plan` / `remove_from_plan` (the "Plan" mechanism — see below), `search_knowledge` (the vector-DB-backed general-knowledge tool, AD-10), `update_profile`, and `check_schedule` (deterministic meeting-time conflict check across named sections). `server/llm/budget.py`'s `ToolBudget` caps how many tool calls one reply may make (`MAX_REFUSED_ROUNDS` refusal rule), shared by both providers.
- **Note:** an earlier, generic-registry design (`show_course_cards`/`show_progress`/`show_course_set` tools serving a Feature 6/7 "Shortlist"/"Course Set Builder" concept) was never built. What shipped instead is a direct **Plan** mechanism: a course card's own "Add to plan" / "Add as an alternative" controls (`CourseCard.tsx`) call `add_to_plan`, landing the course straight into a live weekly calendar (`client/src/chat/plan.ts`, `server/services/planner.py`) with real-time conflict detection (`conflictsFor()`) against whatever's already in the plan — no shortlist, no feedback marks, no student ranking step, no system-generated candidate sets. `remove_from_plan` is the same mechanism's inverse, triggered by chat request.

### AD-4 — Single mutation path per action

- **Binds:** FR-4 (profile edits), Feature 6/7's Plan mutations (`add_to_plan`/`remove_from_plan`)
- **Prevents:** two entry points (e.g. a chat tool and a REST route) independently writing the same piece of session state and drifting out of sync on validation or side effects
- **Rule:** Each state-mutating student action has exactly one services/ function that performs the write; every entry point that can trigger that action calls through that same function rather than touching stores/ directly or re-implementing the mutation inline. That function lives in one `server/services/<feature>.py` module named for the Feature it belongs to — confirmed in practice by `services/planner.py`, the one module both `add_to_plan` and `remove_from_plan` (AD-3) route through — a new entry point for an existing action imports the existing function from that module; it never creates a second one because it couldn't find the first.

### AD-5 — LLM provider seam isolation

- **Binds:** chat-completion/tool-loop calls only (not embeddings — see AD-11, which decoupled from this seam entirely at this Update)
- **Prevents:** any provider's SDK-specific types/calls leaking into services/, routes/, or rules/, which would turn adding/swapping a provider into a cross-cutting rewrite instead of a seam swap
- **Rule:** All chat-completion provider calls stay behind `server/llm/`; services/ call them through a provider-agnostic interface, never importing a provider SDK directly. A second real provider has shipped: `server/llm/provider.py` selects between `server/llm/gemini_client.py` and `server/llm/openrouter_client.py` via the `LLM_PROVIDER` env var (`"gemini"` default, `"openrouter"` the other valid value; anything else raises). Both clients must import `TOOL_DECLARATIONS`, `execute_tool`, and `split_display` from the single shared `server/llm/tools.py` rather than each defining its own tool schema/execution — confirmed both already do this; it is what keeps the two providers' tool-calling behavior from silently diverging, and the same rule binds any future third provider.
### AD-6 — Session/identity

- **Binds:** Feature 1 (Intake & Profile), Feature 6/7 (Course Recommendations & Plan), Feature 8 (Export); NFR-3
- **Prevents:** ambiguous privacy-notice gating and scattered new-vs-stale-token checks that lazy (on-first-request) session creation would cause; cookie-lifecycle/CORS friction a cookie-based design would cause
- **Rule:** A session is created explicitly via `POST /sessions`, which returns an opaque token (AD-7). The client sends it back on every subsequent request via the header `X-Session-Id` — this exact name, not a project-specific variant (`Authorization: Bearer`, `X-Session-Token`, etc.). A request bearing a token the server no longer recognizes as live gets `410 Gone`, not a silent new session.

### AD-7 — Session lifecycle

- **Binds:** Feature 1, Feature 6, Feature 7, Feature 8; NFR-3
- **Prevents:** idle sessions accumulating unbounded in `user_data.db`; a request being served against a session that is stale but not yet swept
- **Rule:** Tokens are generated with `secrets.token_urlsafe(32)`, not UUID4. A periodic in-process sweep deletes any session row idle longer than `SESSION_IDLE_MINUTES` (default 120, env-configurable). Independently, every request reads `last_active_at` and returns 410 if the session is stale even before the next sweep runs.
- **Gap, confirmed not built:** FR-38's explicit "end chat" action, which would trigger the same deletion immediately through the same path the sweep uses, does not exist anywhere in the codebase. Today, a session's data disappears only by waiting out `SESSION_IDLE_MINUTES`, never on explicit student request; that specification stands as a real, intended invariant for whoever builds it (reuse the sweep's deletion path, don't invent a second one), not a description of current behavior.

### AD-8 — Narrowed rules/ package

- **Binds:** FR-31 (conflict-aware Plan construction — live, incremental conflict detection via `conflictsFor()`, not a batch walk over a ranked list)
- **Prevents:** rules/ regrowing into the old all-encompassing requirement-evaluator it was before the vector-DB pivot — scope creep that would pull SQL/LLM/FastAPI dependencies into what must stay a pure, synthetic-profile-testable package
- **Rule:** `server/rules/` contains only schedule-conflict detection and course-set construction. No module under rules/ imports a DB driver, the genai SDK, or FastAPI. Every function in rules/ must be exercisable from a synthetic student profile with no live DB connection and no API key.

### AD-9 — Degree progress: deterministic SQLite evaluation, not retrieval

- **Binds:** Feature 2 (Degree Progress); FR-5b (double-counting policy), FR-7, FR-19 (no fabrication)
- **Prevents:** progress/prerequisite determinations drifting into soft, model-reasoned judgment calls that differ run to run — and, now that the mechanism is deterministic, two callers computing "missing requirements" with two different resolution rules
- **Rule:** Degree progress is computed by `server/services/degree_progress.py`'s `compute_program_progress`, the one function every caller (the `/degree-progress/*` routes and `server/services/planner.py`'s suggestion-prioritization) goes through. It loads a program's `requirement_lines` rows via `server/stores/requirement_store.py` (AD-1, the sole reader of `requirements.db`), resolves each line's real satisfying-course codes against `course_advising.db` by one of five `resolution_kind`s (`courses` — an explicit slot list, each slot one course code or a group of interchangeable alternatives; `attribute`; `subject`; `subject_range`; `same_subject`), and evaluates each resolved line with the pure, synthetic-profile-testable `server/rules/degree_progress.evaluate_requirement_line` (AD-8). Status is `met` / `in_progress` / `not_met` — structured output, never free prose, and nothing here calls an LLM or a vector store.
- **Note:** an earlier RAG-based design assumed progress reasoning would run against ChromaDB passages, with double-counting enforced by a `rules/attribution.py` dedupe over `{course, program, requirement_line}` tuples extracted from prose. That was never built; the team shipped a fully structured `requirements.db` (`requirement_lines`/`programs` tables) instead, so there is no course-identity-extraction problem to solve. Double-counting is enforced directly in `compute_program_progress`: lines are evaluated in fixed `id` order, and once a specific course code is claimed as one line's satisfying course, it's removed from the available completed/in-progress pool before evaluating any later line *within that same program* — so a course never counts twice toward one major/minor/curriculum panel. A course may still satisfy one major/minor line and a separate gen-ed/graduation line at the same time, since those are two different calls to `compute_program_progress` over two different pools (cross-category double-counting remains allowed, per FR-5b).

### AD-10 — Vector database: ChromaDB, multi-domain general-knowledge search

- **Binds:** Feature 9 (Structured Requirement & Prerequisite Data's general-knowledge surface, exposed via the `search_knowledge` tool); FR-39, FR-40, FR-41
- **Prevents:** per-caller drift on how the vector store is opened, where its data lives, and what counts as "no match" — each would otherwise be re-decided ad hoc as new callers are added
- **Rule:** General-knowledge retrieval (program/course descriptions, Gettysburg Curriculum/checksheet text, and short Wikipedia explanations of concepts courses teach) runs against ChromaDB (PyPI package `chromadb`), via `scripts/index_knowledge.py: open_collection(domain=...)` — a `PersistentClient` pointed at `knowledge/vector-database/<domain>/chroma/` — embedded/local, no separate server process. **Four separate domains/collections, not one:** `programs`, `courses`, `general-curriculum`, and `concepts` (the Wikipedia-sourced domain, built via `scripts/fetch_wikipedia_concepts.py` + `scripts/extract_course_concepts.py`), each its own `DOMAINS[domain]` entry (chroma path + collection name) in `scripts/index_knowledge.py`. `server/services/knowledge_search.py: search_knowledge()` is the one read path — embeds the query once, searches every domain via `search_all`, and merges hits by distance; it backs the `search_knowledge` tool in `server/llm/tools.py` and is **not** a `stores/` module (AD-1 is SQL-only; this is a separate, parallel boundary for vector/document storage).
- **Note:** an earlier single-collection design named one `COLLECTION = "cs-programs"` constant and a thin `server/services/program_requirements.py` wrapper, both since superseded: `program_requirements.py` doesn't exist, and degree-progress reasoning itself moved to the deterministic path in AD-9 — this vector store now serves only the conversational advisor's general-knowledge questions, not progress/prerequisite determinations. Also corrects the prior "CS-department only" coverage gap: `programs`/`courses`/`general-curriculum` span the full catalog and curriculum, not just Computer Science.
  - **Distribution — pinned.** `knowledge/requirements.txt` pins `chromadb==1.5.9` and `nomic[local]==3.9.0` (confirmed current).
  - **Security — never run ChromaDB's server mode.** Use `PersistentClient` only; never `chroma run` / `HttpClient`, and never pass `trust_remote_code=True` to any embedding-function config. CVE-2026-45829 ("ChromaToast," CVSS 10, pre-auth RCE) lets a malicious model reference execute code on ChromaDB's HTTP collections-creation endpoint *before* auth runs. This project's embedded/no-server design is not vulnerable by construction (no listening port), but that protection only holds as long as nothing ever starts ChromaDB's server.
  - **Concurrency — single writer/reader process, still a live gap.** `PersistentClient` is not safe for concurrent multi-process access against the same on-disk path. The backend must run as a single uvicorn worker process (no `--workers > 1`). `open_collection(domain=...)`'s default (`collection=None`) opens a fresh `PersistentClient` on every `search()` call, for every domain — still not cached as one module-level handle. The ingestion pipeline (`scripts/index_knowledge.py: index_passages`) must not run while any backend process holds a domain's store open — refresh procedure is: stop the backend, run ingestion, restart.
  - **Distance metric.** Every domain's collection is created with an explicit `metadata={"hnsw:space": "cosine"}` in `open_collection()`, never left at Chroma's implicit default — must never change without a full re-ingestion of that domain, since FR-40's confidence threshold is a raw similarity-score constant that only means the same thing run to run if the distance space never silently drifts.
  - **Embedding-function safety.** Every domain's collection is created with the registered `SuppliedVectors` `EmbeddingFunction` (`scripts/index_knowledge.py`), whose `__call__` raises `RuntimeError` if ChromaDB ever tries to embed internally — every caller is forced to pass Nomic vectors in explicitly (AD-11).
  - **Record shape.** Each passage's `id` is the ChromaDB record's one required, unique identifier; program/title/source context (`title`, `degree`, `program_type`, `parent_id`, etc.) lives in `metadata`. `knowledge_search.py` expands program-domain hits to their unique parent sections via `expand_hits`/`load_program_parents` before returning results.
  - **FR-40's confidence threshold is still not implemented — a live gap.** `search()` returns whatever ChromaDB's `query()` ranks nearest (capped at `n_per_domain=3` per domain, `MAX_RESULTS=6` overall), with no cutoff applied — a question with no genuinely relevant passage in any domain still gets an answer built from the nearest (irrelevant) one. This must be added as one constant, owned by `knowledge_search.py` or `scripts/index_knowledge.py` — not re-decided per caller.

### AD-11 — Embedding source: Nomic, running locally

- **Binds:** Feature 9, FR-39
- **Prevents:** a future caller assuming embeddings go through the Gemini/OpenRouter chat seam (AD-5) or require network access/an API key — neither is true
- **Rule:** Requirement-page embeddings are generated via Nomic (`nomic-embed-text-v1.5`, PyPI package `nomic[local]`), run with `inference_mode="local"` in `scripts/embed_knowledge.py` — genuinely local inference, no API call, no API key. An earlier design specified Gemini's embedding API via the `google-genai` client instead; the team shipped Nomic. This decouples embeddings from AD-5's provider seam entirely: Nomic has no chat-completion role and isn't behind `server/llm/` — it's invoked directly from `scripts/`, the same offline-tooling location as `scripts/index_knowledge.py`. Passages use `task_type="search_document"`; a live query must use `task_type="search_query"` (confirmed: `embed_query()` already does this) — using the wrong task type for either side silently degrades retrieval quality without erroring, so any new caller must preserve this asymmetry rather than using one task type for both.

### AD-12 — PDF generation is client-side; a backend route exists only to email a copy

- **Binds:** Feature 8 (Advising Report Export); FR-36, NFR-3
- **Prevents:** the backend becoming the primary place a session's exportable data is assembled, and treating the email side-effect as if it changed where the PDF itself is built
- **Rule:** The advising-report PDF is still generated in the browser (a JS PDF library, built from already-hydrated client state — AD-2's component-hydration rule). There is a backend export route: `server/routes/intake.py`'s `send_plan_pdf_route` accepts the client-generated PDF bytes and calls `server/services/email.py: send_plan_pdf`, which emails them to the student via SMTP (a plain, side-effecting `email.message.EmailMessage` send — no PDF library on the backend, no persistence of the bytes). A second, separate route/function pair (`send_intake_export`) emails a profile-answers summary the same way. NFR-3 ("nothing outlives the session but the PDF, and it lives only on the student's device") no longer holds structurally: a student who uses the email action has sent a copy off-device, to their own inbox, by their own explicit request — this is a real NFR-3 gap to reconcile in the PRD, not just an architecture note (see PRD.md's own correction).

### AD-13 — Requirement knowledge lives in its own top-level `knowledge/` + `scripts/` tree, separate from `database/`

- **Binds:** Feature 9; FR-39, FR-41
- **Prevents:** folding vector/knowledge content into `database/` (where `course_advising.db`/`user_data.db`/`requirements.db` live) or scattering its offline tooling across the backend tree — this is a shared/official, independently-refreshed content source on a different lifecycle (catalog builds, session churn) from both
- **Rule:** ChromaDB's (AD-10) persistent stores live at `knowledge/vector-database/<domain>/chroma/`, one per domain. `knowledge/` holds source snapshots, prepared passage JSONL, and embeddings output per domain; `scripts/` holds the offline pipeline — `prepare_program_knowledge.py`, `prepare_course_knowledge.py`, `prepare_checksheet_knowledge.py`, `prepare_degree_requirements_knowledge.py`, `prepare_concept_knowledge.py`, `prepare_advising_knowledge.py`, `fetch_wikipedia_concepts.py`, `extract_course_concepts.py`, `program_chunking.py`, `embed_knowledge.py`, and `index_knowledge.py` (the collection owner). This cleanly separates "official content + its refresh tooling" from both `database/` (now three SQLite files: `course_advising.db`, `user_data.db`, `requirements.db` — AD-1) and `server/`. Read access from the running backend goes through `server/services/knowledge_search.py` (AD-10) — not a `stores/` module, since AD-1's `stores/` boundary covers SQL only; this is a parallel convention for the vector store. The knowledge pipeline runs only while no backend process holds a domain's ChromaDB store open (AD-10's concurrency rule), never concurrently.
- **Coverage.** `programs`/`courses`/`general-curriculum` span the full catalog/curriculum (per-department `prepare_program_knowledge.py` runs across departments, not just Computer Science) — `requirements.db`'s structured checklist data (AD-9) and this vector store's general-knowledge passages are both populated project-wide, not scoped to one department.
- **Live coupling (confirmed, still true in the current shape):** `scripts/` is organized as offline tooling, but `server/services/knowledge_search.py` has a hard runtime `import` into `scripts/index_knowledge.py` (→ `scripts/embed_knowledge.py`), executed on every live chat turn that calls `search_knowledge`. `scripts/` is therefore not safely refactorable in isolation the way "offline tooling" implies — a signature change to `search()`/`search_all()`/`open_collection()` made purely for the offline pipeline's convenience breaks the live backend import with no compile-time warning. Treat `scripts/index_knowledge.py`'s read-path functions as a de facto public API of the live backend, not an internal implementation detail of the offline pipeline.

### AD-14 — Session state read via tools, not wholesale injection

- **Binds:** Feature 5 (Conversational Advisor); NFR-4, Privacy Constraints
- **Prevents:** the full student profile (intake answers, plan) being attached to every `/chat` request by default — the only way NFR-4's "model receives only what the current question needs" can be an enforced property rather than a hopeful default
- **Rule:** The advisor never receives the student's full profile as part of its base context. It reads session state (profile fields, plan) only through dedicated read tools/context (e.g. `update_profile`'s current state, the plan passed into `server/services/planner.py`) called on demand, same as it reads catalog/requirement data. No code path attaches `session_store` output directly to the LLM request body.

### Dependency direction

```mermaid
graph LR
  routes --> services
  services --> llm
  services --> rules
  services --> stores
  services --> knowledge_search["knowledge_search.py"]
  stores --> catalog_store["catalog_store.py"]
  stores --> session_store["session_store.py"]
  stores --> requirement_store["requirement_store.py"]
  catalog_store --> course_advising_db[("course_advising.db")]
  session_store --> user_data_db[("user_data.db")]
  requirement_store --> requirements_db[("requirements.db")]
  rules --> degree_progress_rule["rules/degree_progress.py"]
  knowledge_search --> index_knowledge["scripts/index_knowledge.py"]
  index_knowledge --> vector_store[("knowledge/vector-database/*/chroma/")]
```

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming (entities, vocabulary) | Canonical terms per PRD §3 Glossary: Student, Course, Section, Session, Intake, Profile, Progress panel, Plan. Requirement status is one of `met` / `in_progress` / `not_met` — **not** `outstanding`, to match the existing codebase's convention. |
| Course cards & the Plan | A recommended or single-looked-up course card has exactly two placement controls — "Add to plan" and "Add as an alternative" (`CourseCard.tsx`'s `course-save`/`course-save-alternative`) — not the retired three-value feedback-mark scheme (`not_for_me`/`interested`/`definitely_taking`) from an earlier design. A plan entry's slot is `"week"` or `"alternative"` (`server/services/planner.py: Slot`). |
| Data & formats (ids, keys) | A course is identified by `(course_id, code)`; a section is identified by `(term, class_number)` — both per the existing `course_advising.db` schema conventions, reused rather than re-derived for `session_store.py`/`requirement_store.py`. A requirement_lines row is identified by its SQL `id` (requirements.db, AD-9) — a plain integer PK, not a ChromaDB-style string id. A general-knowledge passage is identified by its own `id` field in ChromaDB (AD-10) — a separate identifier scheme from both, not forced into either shape. |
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
| Nomic embeddings | `nomic[local]` — local inference, no API key. Replaces an earlier design that specified the Gemini embedding API; see AD-11. |

## Structural Seed

```text
server/
  app.py                       # FastAPI entrypoint — config, lifespan, router wiring
  routes/
    sessions.py              # POST /sessions, session header validation (AD-6)
    chat.py                   # /chat — text|error|context stream (AD-3)
    courses.py                # course/term lookup route
    intake.py                 # intake submission + export-by-email + send-plan-pdf-by-email routes (AD-12)
    degree_progress.py        # GET /degree-progress/{program_id}, /major, /minor (AD-9)
  services/
    session.py                # session lifecycle — create, sweep, staleness check (AD-6, AD-7)
    chat.py                    # chat orchestration
    conversations.py
    course_lookup.py           # raw SQL — course/section lookup (AD-1)
    term_lookup.py              # raw SQL — term resolution (AD-1)
    course_search.py
    course_cards.py
    intake.py
    knowledge_search.py        # read path over the vector DB; backs the search_knowledge tool (AD-10, AD-13)
    degree_progress.py         # compute_program_progress orchestration — the deterministic path (AD-9)
    program_catalog.py         # resolves a student's declared/intended major(s)/minor(s) to program_id(s)
    planner.py                 # request-local Plan state (add/remove, week vs. alternative slot)
    schedule_check.py          # backs the check_schedule tool
    email.py                   # the one side-effecting email service — send_intake_export, send_plan_pdf (AD-12)
  stores/
    catalog_store.py          # sole reader of course_advising.db (AD-1)
    session_store.py           # sole reader/writer of user_data.db (AD-1, AD-6, AD-7)
    requirement_store.py       # sole reader of requirements.db, plus attribute/subject resolvers (AD-1, AD-9)
  rules/
    conflicts.py               # schedule-conflict detection + course-set construction (AD-8)
    degree_progress.py         # pure evaluate_requirement_line (AD-8, AD-9)
  llm/
    gemini_client.py            # one of two chat providers (AD-5)
    openrouter_client.py         # the other chat provider (AD-5)
    provider.py                  # LLM_PROVIDER env-var switch between the two (AD-5)
    tools.py                     # single shared tool-declaration/execute/dispatch source (AD-3, AD-5)
    planner_tools.py             # planner-specific tool argument models/dispatch
    budget.py                    # ToolBudget — per-reply tool-call cap, shared by both providers
    prompt.py                    # SYSTEM_INSTRUCTION, MAX_TOOL_CALLS
database/
  course_advising.db          # structured catalog/section/prerequisite data
  user_data.db                 # session + profile + plan state
  requirements.db               # structured requirement_lines/programs — the deterministic degree-progress source (AD-9)
knowledge/                    # top-level tree, not under database/ or server/ (AD-13)
  vector-database/
    programs/chroma/           # one ChromaDB PersistentClient dir per domain (AD-10)
    courses/chroma/
    general-curriculum/chroma/
    concepts/chroma/            # Wikipedia-sourced course-concept passages
scripts/                      # top-level tree — offline knowledge-pipeline tooling (AD-13)
  prepare_program_knowledge.py
  prepare_course_knowledge.py
  prepare_checksheet_knowledge.py
  prepare_degree_requirements_knowledge.py
  prepare_concept_knowledge.py
  prepare_advising_knowledge.py # advising/AP-IB passage prep, same domain-prep pattern as the above
  audit_advising_knowledge.py   # QA tooling for the advising-knowledge pipeline
  verify_advising_knowledge.py  # QA tooling for the advising-knowledge pipeline
  extract_course_concepts.py
  fetch_wikipedia_concepts.py
  program_chunking.py
  embed_knowledge.py           # Nomic local embedding (AD-11)
  index_knowledge.py           # collection owner: open/index/search, all 4 domains (AD-10)
```

```mermaid
graph LR
  client["React Client"] <--> backend["FastAPI Backend (server/)"]
  backend <--> catalog_db[("course_advising.db")]
  backend <--> user_db[("user_data.db")]
  backend <--> req_db[("requirements.db")]
  backend <--> vector_db[("knowledge/vector-database/*/chroma/")]
  backend <--> gemini["Gemini API (chat)"]
  backend <--> openrouter["OpenRouter API (chat, alt. provider)"]
  backend <--> smtp["SMTP (plan-PDF / intake-export email)"]
```

## Capability → Architecture Map

| Capability / Area | Lives in | Governed by |
| --- | --- | --- |
| Feature 1 — Intake & Profile | `routes/sessions.py`, `routes/intake.py`, `services/session.py`, `services/intake.py`, `stores/session_store.py` | AD-6, AD-7, AD-1 |
| Feature 2 — Degree Progress | `routes/degree_progress.py`, `services/degree_progress.py`, `stores/requirement_store.py`, `rules/degree_progress.py` | AD-9, AD-1, AD-8 |
| Feature 3 — Course & Term Catalog Lookup | `services/course_lookup.py`, `services/term_lookup.py`, `stores/catalog_store.py` | AD-1 (structured-only, no vector DB) |
| Feature 4 — Prerequisite Eligibility Checking | `services/course_lookup.py` (`course_prerequisites.enforced_text`), `llm/` (free-text interpretation only — no vector DB, same structured-only reality as Feature 3) | AD-1, AD-5 |
| Feature 5 — Conversational Advisor | `routes/chat.py`, `services/chat.py`, `llm/provider.py`, `llm/gemini_client.py`, `llm/openrouter_client.py`, `llm/tools.py`, `llm/budget.py` | AD-3, AD-5, AD-2 |
| Feature 6/7 — Course Recommendations & Plan (incl. the single-course lookup card and the "Plan" mechanism that replaced the retired Shortlist/Course Set Builder design) | display/mutation tools in `llm/tools.py` (`show_courses`, `show_course_card`, `add_to_plan`, `remove_from_plan`), `services/course_cards.py`, `services/planner.py`, `rules/conflicts.py`, `stores/session_store.py` | AD-3, AD-2, AD-8, AD-4 |
| Feature 8 — Advising Report Export | PDF generated client-side; `routes/intake.py` + `services/email.py` for the optional email-a-copy action | AD-12 |
| Feature 9 — Structured Requirement & Prerequisite Data | `knowledge/` + `scripts/` (ingestion/refresh pipeline), read via `services/knowledge_search.py` | AD-13, AD-10, AD-11 |

## Deferred

- **Config/secrets management.** The env-var surface is growing: `API_KEY`, `MODEL`, `SESSION_IDLE_MINUTES`, and now `LLM_PROVIDER`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` (AD-5) — with no stated convention for how any of it is documented or validated at startup (an invalid `LLM_PROVIDER` value currently only fails at first request, inside `provider.py`'s `if/elif`, not at startup). No AD here because no divergence was identified yet — named so it isn't silently skipped, not because it's decided.
- **Chunking strategy for the general-knowledge pipeline (ties to AD-10/AD-13).** `program_chunking.py` exists, but whether every domain's passages are chunked consistently (vs. some still whole-section) hasn't been re-audited since AD-9 moved degree-progress reasoning off this pipeline entirely — this is now purely a general-knowledge-quality question (FR-39/FR-41), not a course-identity-extraction one. Needs real experimentation before being pinned as an AD.
- **Retrieval top-k and "nothing relevant" policy (ties directly to AD-10/FR-40's already-flagged gap).** `N_PER_DOMAIN = 3` and `MAX_RESULTS = 6` are hardcoded in `scripts/index_knowledge.py` with no stated rationale — how many passages to retrieve per domain and overall, and what the system does when none are genuinely relevant (distinct from, but related to, FR-40's confidence threshold, which decides relevance; this decides volume). Needs experimentation, not an invented number.
- **Model inference parameters (temperature, top-p, top-k) are unpinned for both chat providers.** Neither `gemini_client.py` nor `openrouter_client.py` sets these — each falls through to provider defaults, which could differ between Gemini and OpenRouter in ways that matter (the professor has suggested experimenting with these, e.g. via a tool like Linc, rather than shipping on defaults). Once tuned, these should be pinned once (per AD-5's seam) rather than left to diverge per-provider.
- **Two live bugs in the general-knowledge retrieval path, not yet fixed (see AD-10).** `server/services/knowledge_search.py: search_knowledge()` is already wired into `server/llm/tools.py` as the `search_knowledge` tool. (1) Cache a single collection handle per domain instead of opening a fresh `PersistentClient` on every `search()` call. (2) Implement FR-40's confidence threshold, which doesn't exist yet — every query currently returns its nearest matches regardless of relevance.
- **Logging/observability.** Not addressed at all this run — no convention for what gets logged, at what level, or where. Same status as config/secrets: an open dimension, not a silent gap.
- **Vite version.** The Stack table pins Vite 7 (verified-current in the existing `client/package.json`); a review surfaced that Vite 8 (a major architectural shift — new Rolldown bundler) released March 2026 and is now at 8.1. Upgrading touches already-working client code outside this architecture run's scope — the team should decide whether to upgrade, not have it decided here by default.
- **TypeScript and Tailwind CSS versions.** Same treatment as Vite, flagged for the same reason (a version-check review surfaced it, not decided here): the Stack table pins TypeScript 5.9 and Tailwind CSS 3, each one major version behind a long-GA successor (TypeScript 6.0, March 2026; Tailwind 4.0, January 2025). Neither was in scope for this Update's AD-10 reversal — named here only so the gap isn't silently inconsistent with how Vite 8 was handled.
- **Testing strategy for RAG-based general-knowledge Q&A (Feature 5/`search_knowledge`).** Degree progress and prerequisites are deterministic now (AD-9), but the conversational advisor's general-knowledge/major-fit answers still go through retrieval, so outputs there aren't guaranteed identical run to run. Testing that path likely needs evaluation-style spot-checks against an expected-answer set rather than exact-match assertions — not resolved in this run.
- **System prompt rewrite.** Replacing "General conversation is welcome" with advising-only scope per FR-18/AR-16 is a concrete follow-up edit to `llm/gemini_client.py`, not an architectural invariant — no AD was written for it.
- **Deployment/hosting target.** Still local-first per the existing adopted convention; no production host has been decided.
- **NFR-8/NFR-9 visual-design specifics.** Explicitly deferred to UX/frontend by the PRD itself (interface feel, consistent visual design across chat/cards/panel/calendar/report) — not this architecture's job.
- **NFR-1 (1-second loading indicator).** A frontend/UX implementation detail, not an architectural invariant — no backend contract depends on it, and nothing here would let two units build it incompatibly. Deferred for the same reason as NFR-8/9, named explicitly rather than left silent.
