---
status: final
stepsCompleted: [1, 2, 3, 4]
inputDocuments:
  - _bmad-output/planning-artifacts/prds/prd-cs440-2026-10-19/prd.md
  - _bmad-output/planning-artifacts/architecture/architecture-cs440-2026-10-19/ARCHITECTURE-SPINE.md
  - _bmad-output/planning-artifacts/ux-designs/ux-cs440-2026-10-19/DESIGN.md
  - _bmad-output/planning-artifacts/ux-designs/ux-cs440-2026-10-19/EXPERIENCE.md
---

# CS440 Course Advisor - Epic Breakdown

## Overview

This document provides the complete epic and story breakdown for CS440 Course Advisor, decomposing the requirements from the PRD and Architecture spine into implementable stories.

**POST-FINAL AMENDMENT:** a UX design pass (`ux-designs/ux-cs440-2026-10-19/DESIGN.md` + `EXPERIENCE.md`) and a full interactive prototype (`mockups/full-prototype.html`) were produced after this draft, and a round of PRD/architecture amendments followed from iterating on that prototype. This document has been refreshed to match: new/changed FRs below (FR-1's preprompt exception, FR-5's matching panel exception, FR-22's intake-gate and ≥12-without-padding consequences, FR-27's origin-agnostic shortlist, new FR-28a, FR-29's default ranking order) are reflected in the Requirements Inventory, FR Coverage Map, and the affected stories. This still stays at FR-level behavioral granularity, same as the rest of this document — exact UI presentation (copy, colors, pagination batch sizes, component layout) is DESIGN.md/EXPERIENCE.md's job, not re-derived into acceptance criteria here. The FR-7 inventory line below was also corrected independently of this round — it still described an earlier structured-first/vector-fallback draft the PRD's Key Decisions explicitly dropped in favor of a single vector-DB source, predating even this draft's own input PRD.

**Supersedes the Oct 7, 2026 epics draft**, which referenced an older PRD and architecture spine (both now superseded/deleted). Only Epic 1's story-level detail from that draft is being carried forward as reference material to adapt, not as-is — everything else here is extracted fresh.

## Requirements Inventory

### Functional Requirements

- **FR-1: Structured intake questionnaire.** A student with a new session is presented a questionnaire board asking for class year (mandatory, First-year/Sophomore only), major(s)/minor(s) (declared, intended, or undecided), interested department(s) (catalog-search-with-autocomplete + free-text "Other"), and completed/current courses, before the chat opens. **Exception:** a student who selects a Welcome-screen preprompt skips intake entirely and enters the conversation directly with no profile set; the answer says so plainly and offers a direct way back to intake, which returns to the same conversation rather than restarting it.
- **FR-2: Catalog-backed course entry.** Courses entered in the intake are chosen from the course catalog (search or browse), never typed freely; duplicate codes (e.g. MATH 112 regular vs. Honors) shown as separate labeled options.
- **FR-3: Partial intake allowed.** A student can leave any intake question unanswered except class year, and still reach the chat.
- **FR-4: Mid-session profile editing.** The student can reopen and change any intake answer during the session; later answers reflect the change immediately.
- **FR-5: Progress panel shown after intake.** Right after intake, a panel lists each applicable requirement — major(s)/minor(s), the Gettysburg Curriculum, and graduation requirements — with status met / in progress / not met. In-progress requirements name the semester/term the course is being taken in. Does not auto-open for FR-1's preprompt-exception entry path, since there is no profile yet to show; the manual toggle (FR-5a) still works and degrades to the same "undecided"-style display.
- **FR-5a: Student-controlled panel visibility.** The student can open/close the progress panel at will.
- **FR-5b: Double-counting policy.** A course may count toward a major/minor AND a gen-ed/graduation requirement simultaneously; at most one line within the same program.
- **FR-6: Progress available on request in chat.** The student can ask for progress at any point; reflects profile edits since.
- **FR-7: Requirement reasoning via vector database.** Progress and prerequisite determinations are reasoned via a vector database of official requirement content (RAG), not a deterministic rule grammar. **Correction:** the vector DB is the **sole** source for all major/minor/gen-ed/graduation reasoning — there is no competing structured `program_requirements` table and no priority/fallback logic; a two-source version was considered and explicitly dropped in the PRD's Key Decisions because it left undefined what happens when the two sources disagree. (This inventory line predated that PRD decision; corrected here, independent of this round's other amendments.)
- **FR-8: Estimate disclaimer.** Every progress view states it is an estimate, not an official degree audit.
- **FR-8a: Unrecognized program handling.** If a declared/intended major/minor returns no vector match above the confidence threshold (FR-40), the system says so and asks the student to clarify.
- **FR-9: Course and term lookup.** Given a course code and term, returns title, description, credits, prerequisite text, and every section (meeting days/times, location — may be TBD, instructor, seat counts). Names the term.
- **FR-10: Semester names resolve to terms.** Ambiguous term names prompt a clarifying question.
- **FR-11: Honest absence and ambiguity.** Nonexistent courses/offerings are reported plainly; duplicate codes show all matches.
- **FR-12: Seat data freshness — placeholder.** Deferred to future work; not specified in this PRD.
- **FR-13: Prerequisite verdict.** Compares completed/current courses against a course's prerequisites (read from `course_advising.db`'s existing enforced_text, not vector-reasoned); returns satisfies / partially satisfies / does not satisfy, plus remaining prerequisites. In-progress courses count as "pending completion."
- **FR-14: Non-verifiable conditions flagged separately.** Instructor permission, major membership, class standing, placement — named as conditions, never treated as met/unmet.
- **FR-15: No data, no verdict.** If prerequisite text can't be found/reasoned over, says so rather than implying eligibility.
- **FR-16: Natural-language advising Q&A.** Covers courses, prerequisites, requirements, progress, schedules, AND major/program fit based on interests (e.g. "what major fits my interests?").
- **FR-17: Conversational context within the session.** Follow-ups understood without repetition.
- **FR-18: Advising-only scope.** Declines non-advising questions in one sentence, redirects.
- **FR-19: No fabrication.** Missing data is reported as missing, never filled in.
- **FR-20: Interactive components inline.** Progress panel, course cards, course-set/calendar, advising report render inline in the conversation.
- **FR-21: Plain-language failure.** No stack traces/API errors/internal identifiers shown to the student.
- **FR-21a: Advisor stays available during structured phases.** The conversational advisor is not blocked/suspended while the student is in the Course Set Builder flow.
- **FR-22: Fitted recommendations.** Suggests courses matching interests/major/outstanding requirements; only courses with a section in the target term; never already-completed courses. Requires completed intake — any trigger reached before intake is done routes to the intake board first, returning to the same conversation once complete. Returns at least 12 courses whenever that many genuinely exist; never padded to hit the count if fewer real matches exist.
- **FR-23: Requirement and eligibility flags.** Cards show requirement badges and prerequisite verdict; ineligible courses flagged and ranked after eligible ones.
- **FR-24: Course cards.** Scrollable list; each card has code, title, description, badges, section info; list opens with a reason, ends by naming the concrete next action (check conflicts or view schedule).
- **FR-25: Three feedback marks.** Exactly `not interested` / `interested` / `definitely taking` per card — no "Add to Plan".
- **FR-26: Feedback refines later recommendations.** Excludes not-interested and already-shortlisted; favors similar-to-interested.
- **FR-27: The shortlist.** Every course marked interested or definitely-taking, regardless of whether it came from the system's suggestions or a student-initiated lookup (FR-28a); viewable any time; feeds Feature 7.
- **FR-28: Nothing fits.** Offers to relax exactly one filter: interest area, requirement, or term.
- **FR-28a: Student-initiated course lookup within recommendations.** The student can search for a specific course by code/title within the recommendation view and add it as a full card — same badges, section info, and feedback marks as any recommended card, reasoned the same way (never a lighter-weight placeholder). A course already present is revealed rather than duplicated.
- **FR-29: Shortlist ranking.** The student ranks their own shortlist preference order (not an auto-solver). The ranking view's starting order places "definitely taking" courses ahead of "interested" ones, reflecting stated intent, not a system priority; the student can still freely reorder from there.
- **FR-30: Course-count choice.** Chat asks 4- vs. 5-course semester (default 4); the only scheduling-preference control in v1.
- **FR-31: Conflict-aware set construction.** Walks the ranked list top-down, including each course unless it time-conflicts with one already included; reports skips with reason. Same-day meeting overlap = conflict (lecture+lab alike); TBA sections flagged, not silently included/excluded; any lab section pairs with any lecture section of the same course.
- **FR-32: Schedule preview.** Weekly calendar view of the current set on request.
- **FR-33: Three candidate sets.** Top-preferred set plus 2 alternatives, generated by swapping 1 course (Alt 1) / 2 courses (Alt 2) out of the top set for the next-best-ranked shortlisted course(s); each independently respects FR-31.
- **FR-34: Planning-only disclaimer.** States the set/calendar does not register the student.
- **FR-35: Finalization confirmation.** Chat confirms the student likes the set before export.
- **FR-36: PDF export.** Entirely client-side (no backend involvement, per architecture AD-12); carries generation date, term, and disclaimers; the only artifact outliving the session.
- **FR-37: Report contents.** Degree progress (incl. in-progress courses' term) + finalized course set; no separate raw completed/current-course list.
- **FR-38: Post-export continuation.** Asks for remaining questions; offers explicit "end chat" if none. Triggers immediate session deletion (architecture AD-7), not just idle-timeout deletion.
- **FR-39: Vector database of official requirement pages.** All majors/minors/Gettysburg Curriculum/graduation requirement pages scraped and embedded from day one (no staged rollout); each record retains its source page/URL.
- **FR-40: Confidence threshold for "not found".** A similarity-score cutoff below which a vector query is "no match" (feeds FR-8a), defined once alongside `scripts/chroma_knowledge.py` — **not yet implemented in the shipped code** (architecture AD-10).
- **FR-41: Traceability.** Vector-sourced answers traceable back to their source page.

### NonFunctional Requirements

- **NFR-1:** Processing/loading indicator within 1 second of a message or component action. *(Frontend concern — architecture Deferred, no backend contract depends on it.)*
- **NFR-2:** Replies stream as produced.
- **NFR-3:** No student data persists beyond the session except the client-side PDF.
- **NFR-4:** Model receives only what the current question needs — no full-profile-by-default (enforced architecturally via AD-14, read-tools-only).
- **NFR-5:** HTTPS everywhere; no credentials reach the client.
- **NFR-6:** No crash on invalid input/unavailable source; plain-language message, session preserved.
- **NFR-7:** Desktop Chrome/Firefox/Safari/Edge only in v1; no mobile layout.
- **NFR-8:** Modern-chat feel, streamed replies, animated transitions. *(Capability-level only — visual specifics deferred to UX/frontend, possibly the existing unpulled mockup branch.)*
- **NFR-9:** One consistent visual design across chat/cards/panel/calendar/report. *(Same deferral as NFR-8.)*
- **NFR-10:** Every interactive control clearly labeled.

### Additional Requirements

From `ARCHITECTURE-SPINE.md` (AD-1 through AD-14). Brownfield: no starter template (existing repo is the base; Design Paradigm = plain layered backend, ratified not invented).

**POST-FINAL AMENDMENT (brownfield re-sync):** the backend directory was renamed from its original name to `server/` by the team since this document was first drafted — every path below uses the current name. Several ADs were also substantively revised to ratify real, shipped teammate work rather than the originally-invented design (AD-5, AD-9, AD-10, AD-11, AD-13 below) — see `ARCHITECTURE-SPINE.md`'s memlog for the full investigation.

- **AD-1:** `server/stores/` is the only layer touching SQL persistence (`course_advising.db`, `user_data.db` only — narrowed at this Update). **Migration, not already-true**: raw SQL currently lives directly in `server/services/course_lookup.py`/`server/services/term_lookup.py` — moving it behind a new `catalog_store.py` is itself required work, not a formality. `session_store.py` is net-new. The requirement-knowledge/vector pipeline (Feature 9) is explicitly *excluded* from this AD — it has its own already-adequate boundary, see AD-10/AD-13.
- **AD-2:** Display tools pass IDs only; backend hydrates every rendered field from stores — no LLM-authored display facts.
- **AD-3:** `/chat` NDJSON = `text | component | error`. **Not yet true** — confirmed the stream still only emits `text`/`error`; no component event type exists yet. One display tool + one backend pydantic model + one client TS type per component, registered in exactly two files: `server/components/registry.py` and `client/src/chat/components/registry.ts` (neither exists yet either).
- **AD-4:** One `services/<feature>.py` function per mutating action; every entry point (chat tool or REST route) calls that same function.
- **AD-5:** Only `server/llm/` imports a chat-provider SDK/client. **Revised at this Update**: a second real provider shipped — `server/llm/provider.py` switches between `gemini_client.py` and a new `openrouter_client.py` via the `LLM_PROVIDER` env var (default `gemini`; new dependency `httpx`, new env vars `OPENROUTER_API_KEY`/`OPENROUTER_MODEL`). Both clients must import `TOOL_DECLARATIONS`/`execute_tool`/`split_display` from the one shared `server/llm/tools.py` — confirmed both already do. Embeddings are no longer part of this AD at all — see AD-11.
- **AD-6:** Session created via `POST /sessions`; client sends the token back via header `X-Session-Id` (exact name) on every request; unrecognized/expired token → `410`.
- **AD-7:** Token = `secrets.token_urlsafe(32)`. Deletion via periodic sweep (`SESSION_IDLE_MINUTES`, default 120) AND per-request staleness check AND immediate deletion on FR-38's explicit end-chat action.
- **AD-8:** `server/rules/` narrowed to schedule-conflict detection + course-set construction only (FR-31/33) — pure functions, no SQL/LLM/FastAPI, testable from synthetic profiles with no DB/API key. Not yet built.
- **AD-9:** Double-counting (FR-5b) enforced via structured attribution tuples `{course: {course_id, code}, program: str, requirement_line: str}` + a deterministic dedupe function in `rules/attribution.py` — never prompt-only enforcement. **Real gap confirmed at this Update, flagged for whoever builds Feature 2:** indexed requirement passages are whole-section prose per program (one passage spans an entire major/minor's full requirement list, naming several courses in unstructured text, not one passage per requirement line with per-course metadata) — producing this tuple shape needs a real course-identity-extraction-and-validation step against `course_advising.db`, not just "the LLM coerces its response." Also, the current read path (`search_program_requirements()` in `server/services/program_requirements.py`) strips ChromaDB's `id` and never returns a stable `program_id` — both must be added before this AD is buildable.
- **AD-10:** Vector DB = ChromaDB (`pip install chromadb`, PersistentClient/embedded at `knowledge/chroma/`, no server mode — never `chroma run`/`HttpClient`, never `trust_remote_code=True`, per CVE-2026-45829). Collection owner is `scripts/chroma_knowledge.py` (`COLLECTION = "cs-programs"` constant, explicit cosine metric, a `SuppliedVectors` embedding-function that raises rather than letting Chroma embed internally); read via `server/services/program_requirements.py`, a thin read-only wrapper — **not** a `stores/` module (AD-1's narrowed scope). **`chromadb`/`nomic[local]` are currently unpinned in `knowledge/requirements.txt`** — pin both. **This retrieval path is already wired into the live chat tool loop** (`server/llm/tools.py`/`prompt.py` both call it) — so two real bugs are live today, not future risks: (1) a fresh `PersistentClient` opens on every call with no caching (fix: one module-level handle), and (2) FR-40's confidence threshold doesn't exist at all yet (fix: one constant, applied to `distance` before returning a match).
- **AD-11:** Embeddings via **Nomic** (`nomic-embed-text-v1.5`, PyPI `nomic[local]`, genuinely local inference, no API key) — **reversed at this Update**, this previously specified Gemini's embedding API. Not behind AD-5's seam at all (no chat-completion role); invoked directly from `scripts/embed_knowledge.py`. Passages use `task_type="search_document"`, a live query must use `task_type="search_query"` — preserve this asymmetry.
- **AD-12:** PDF export (FR-36) is entirely client-side — no backend route/dependency.
- **AD-13:** The requirement-knowledge pipeline lives in its own top-level `knowledge/` (source snapshots, prepared passages, the Chroma store at `knowledge/chroma/`) + `scripts/` (offline prep/embed/index tooling) tree — **not** `database/chroma_store/` as originally specified. **Correction:** `scripts/chroma_knowledge.py` is not safely "offline-only" in practice — `program_requirements.py` has a hard runtime import into it, executed on every live chat turn that uses the tool, so its `search()` signature is a de facto live API, not an internal implementation detail. **Known coverage gap:** only the CS department's BA/BS/minor passages are prepared/indexed so far (FR-39 requires all majors/minors from day one — this is the PRD's already-logged `[RISK]` under §4.9 materializing in practice).
- **AD-14:** The advisor reads session state only through read tools (`get_profile`, `get_shortlist`, etc.) — the full profile is never attached to the base `/chat` context.
- **Also:** system prompt in `server/llm/gemini_client.py` (and now `openrouter_client.py`'s equivalent) needs rewriting — "General conversation is welcome" contradicts FR-18's advising-only scope.

### UX Design Requirements

A UX pass now exists, produced after this epics draft: `_bmad-output/planning-artifacts/ux-designs/ux-cs440-2026-10-19/DESIGN.md` (visual system — tokens, components) and `EXPERIENCE.md` (behavior — component patterns, state handling, accessibility floor), plus an interactive prototype at `mockups/full-prototype.html` covering the whole app flow. The epics/stories below were not re-derived from it story-by-story — they stay at FR-level acceptance criteria, same granularity as the rest of this document — but every FR-level behavioral decision that came out of iterating on that UX work (listed in the Overview's POST-FINAL AMENDMENT note) has been folded into the Requirements Inventory and the affected stories.

### FR Coverage Map

| FR | Epic | Gist |
| --- | --- | --- |
| FR-1 | Epic 1 | Structured intake questionnaire |
| FR-2 | Epic 1 | Catalog-backed course entry |
| FR-3 | Epic 1 | Partial intake allowed |
| FR-4 | Epic 1 | Mid-session profile editing |
| FR-9 | Epic 2 | Course and term lookup |
| FR-10 | Epic 2 | Semester names resolve to terms |
| FR-11 | Epic 2 | Honest absence and ambiguity |
| FR-12 | Epic 2 | Seat data freshness — placeholder |
| FR-13 | Epic 2 | Prerequisite verdict |
| FR-14 | Epic 2 | Non-verifiable conditions flagged separately |
| FR-15 | Epic 2 | No data, no verdict |
| FR-16 | Epic 2 | Natural-language advising Q&A |
| FR-17 | Epic 2 | Conversational context within the session |
| FR-18 | Epic 2 | Advising-only scope |
| FR-19 | Epic 2 | No fabrication |
| FR-20 | Epic 2 | Interactive components inline |
| FR-21 | Epic 2 | Plain-language failure |
| FR-21a | Epic 2 | Advisor stays available during structured phases |
| FR-5 | Epic 3 | Progress panel shown after intake |
| FR-5a | Epic 3 | Student-controlled panel visibility |
| FR-5b | Epic 3 | Double-counting policy |
| FR-6 | Epic 3 | Progress available on request in chat |
| FR-7 | Epic 3 | Requirement reasoning via vector database |
| FR-8 | Epic 3 | Estimate disclaimer |
| FR-8a | Epic 3 | Unrecognized program handling |
| FR-39 | Epic 3 | Vector database of official requirement pages |
| FR-40 | Epic 3 | Confidence threshold for "not found" |
| FR-41 | Epic 3 | Traceability |
| FR-22 | Epic 4 | Fitted recommendations |
| FR-23 | Epic 4 | Requirement and eligibility flags |
| FR-24 | Epic 4 | Course cards |
| FR-25 | Epic 4 | Three feedback marks |
| FR-26 | Epic 4 | Feedback refines later recommendations |
| FR-27 | Epic 4 | The shortlist |
| FR-28 | Epic 4 | Nothing fits |
| FR-28a | Epic 4 | Student-initiated course lookup within recommendations |
| FR-29 | Epic 5 | Shortlist ranking |
| FR-30 | Epic 5 | Course-count choice |
| FR-31 | Epic 5 | Conflict-aware set construction |
| FR-32 | Epic 5 | Schedule preview |
| FR-33 | Epic 5 | Three candidate sets |
| FR-34 | Epic 5 | Planning-only disclaimer |
| FR-35 | Epic 6 | Finalization confirmation |
| FR-36 | Epic 6 | PDF export |
| FR-37 | Epic 6 | Report contents |
| FR-38 | Epic 6 | Post-export continuation |

## Epic List

### Epic 1: Start a personal advising session
Student sets up their profile (class year, interests, majors/minors, courses), it persists through a refresh, and nothing outlives the session.
**FRs covered:** FR-1, FR-2, FR-3, FR-4
**Also delivers:** AD-6, AD-7, AD-14 (session/identity infrastructure)
**Builds on:** none

### Epic 2: Talk to the advisor about courses
Student has a real, scope-limited conversation — asks about any course/term, checks prerequisite eligibility — with answers rendered as inline components.
**FRs covered:** FR-9, FR-10, FR-11, FR-12, FR-13, FR-14, FR-15, FR-16, FR-17, FR-18, FR-19, FR-20, FR-21, FR-21a
**Also delivers:** AD-2, AD-3, AD-5 (component protocol, LLM seam); the system-prompt rewrite follow-up item
**Builds on:** Epic 1

### Epic 3: Know where I stand on my degree
Student sees progress toward majors/minors, the Gettysburg Curriculum, and graduation requirements.
**FRs covered:** FR-5, FR-5a, FR-5b, FR-6, FR-7, FR-8, FR-8a, FR-39, FR-40, FR-41
**Also delivers:** AD-9, AD-10, AD-11, AD-13 (vector DB, embeddings, double-counting)
**Builds on:** Epic 1, Epic 2 (component protocol)

### Epic 4: Get recommendations and build a shortlist
Student gets fitted course cards with requirement/eligibility badges, marks feedback, builds a shortlist.
**FRs covered:** FR-22, FR-23, FR-24, FR-25, FR-26, FR-27, FR-28, FR-28a
**Builds on:** Epic 2 (components, prereq verdicts), Epic 3 (requirement badges), Epic 1 (intake gate)

### Epic 5: Build my course set and plan my schedule
Student ranks their shortlist, picks a 4- or 5-course load, gets conflict-free candidate sets with a schedule preview.
**FRs covered:** FR-29, FR-30, FR-31, FR-32, FR-33, FR-34
**Also delivers:** AD-8 (narrowed `rules/` package)
**Builds on:** Epic 4 (shortlist)

### Epic 6: Take it to my advisor
Student finalizes a set, exports a PDF, and ends the session cleanly.
**FRs covered:** FR-35, FR-36, FR-37, FR-38
**Also delivers:** AD-12 (client-side PDF)
**Builds on:** Epic 5 (course set), Epic 3 (progress in the report), Epic 1 (session end)

## Epic 1: Start a personal advising session

Student sets up their profile (class year, interests, majors/minors, courses), it persists through a refresh, and nothing outlives the session.

### Story 1.1: Start an anonymous session behind a privacy notice

As a student,
I want to open the advisor and see what happens to my information before I share anything,
So that I can trust it with my academic details.

**Acceptance Criteria:**

**Given** a browser tab with no session ID in `sessionStorage`
**When** the student opens the app
**Then** the client calls `POST /sessions`, which creates an anonymous `students` row and a session row and returns an unguessable token (`secrets.token_urlsafe(32)`, per AD-7 — not the integer row ID)
**And** the client stores the token in `sessionStorage` and sends it back as `X-Session-Id` on every later request (AD-6)

**Given** a new session
**When** the first screen appears
**Then** a privacy notice says the information is self-reported, used only for this session, deleted when the session ends, and that only what a question needs is sent to the model provider (Privacy Constraints)
**And** the intake cannot begin until the student acknowledges the notice

**Given** a request with a missing, unknown, or ended `X-Session-Id`
**When** any session route receives it
**Then** it returns `410`, and the client clears its stored token and starts a new session with the notice

**Given** the backend code
**When** it is reviewed
**Then** only `server/stores/session_store.py` opens `user_data.db` (AD-1), and the session row carries the token and a `last_active_at` timestamp every authenticated request updates

### Story 1.2: Tell the advisor my class year, interests, and programs

As a first-year or sophomore student,
I want to answer a few quick questions about my class year, interests, and majors and minors,
So that the advisor's answers fit me.

**Acceptance Criteria:**

**Given** an active session that has acknowledged the notice
**When** the intake starts
**Then** it asks for class year (First-year or Sophomore only, mandatory — FR-1), areas of interest (catalog-search-with-autocomplete over every College department, plus a free-typed custom entry — functionally a dropdown-of-every-department-plus-Other, just presented as search-and-pill per the UX pass's shared `catalog-search` component; see FR-1's amendment), and declared or intended majors and minors (also via `catalog-search`, multi-select) with "Undecided" as the no-selection default
**And** it never asks for credits earned or schedule preferences

**Given** any intake question other than class year
**When** the student skips it
**Then** the intake moves on, and the profile records that topic as unanswered, distinct from an empty answer (FR-3)
**And** a student who skips every optional question still reaches the chat

**Given** submitted intake answers
**When** they are saved
**Then** a single service function (`services/intake.py: update_profile`, per AD-4) writes them through `session_store`
**And** invalid values (an unknown program code, an out-of-range class year) get a helpful prompt, never an error page (NFR-6)

**Given** a student who has answered these questions
**When** they refresh the page
**Then** their answers are still there and the intake resumes where they left off

**Given** a student who selects one of the Welcome screen's example preprompt questions instead of starting intake
**When** that happens
**Then** the intake board is skipped entirely and the conversation opens directly to answer that question, with the profile left unset (FR-1's exception)
**And** the answer states plainly that it's general because no profile exists, and offers a direct action back to the intake board
**And** completing intake from that action returns the student to the same conversation rather than restarting it — this reuses the same `update_profile` save path as any other intake completion (AD-4), not a separate one

### Story 1.3: Add my completed and current courses from the catalog

As a student,
I want to find each course I've taken or am taking by searching or by browsing a department,
So that my record is exact and every later answer can rely on it.

**Acceptance Criteria:**

**Given** the course step of the intake
**When** the student types part of a code or title (e.g. "cs 11" or "intro comp")
**Then** autocomplete suggests matching catalog courses, read through `server/stores/catalog_store.py` (AD-1)
**And** the student can instead pick a department and then a course from that department (FR-2)

**Given** a code shared by more than one course (MATH 112, regular and Honors)
**When** it appears in suggestions
**Then** each course is a separate option labelled with its title, and the saved entry is the `(course_id, code)` pair

**Given** a code or name that is not in the catalog
**When** the student tries to enter it
**Then** it cannot be added — no free-typed course codes are accepted

**Given** selected courses
**When** the student marks each as completed or current and continues
**Then** they are saved to a session-scoped profile-courses table through `update_profile`
**And** the existing raw SQL in `services/course_lookup.py` and `services/term_lookup.py` moves behind the new `catalog_store.py` (AD-1) as part of this story, with all existing tests still passing

### Story 1.4: Review and edit my profile during the session

As a student,
I want to see and change what I told the advisor at any time,
So that a forgotten course or a changed major doesn't force me to start over.

**Acceptance Criteria:**

**Given** a student in the chat
**When** they open their profile
**Then** they see their class year, interests, majors and minors with status, and completed and current courses, with unanswered topics shown as unanswered

**Given** the profile view
**When** the student adds, removes, or changes any answer, including adding or removing a course
**Then** the change goes through the same `update_profile` function and validation as the intake (FR-4)
**And** reopening the profile, or refreshing, shows the change

### Story 1.5: My data disappears when the session ends

As a student,
I want nothing I entered to be kept once I'm done,
So that my academic information is not stored anywhere (FERPA).

**Acceptance Criteria:**

**Given** a student who closes the tab
**When** they open the app again in a new tab
**Then** they get a new session with a fresh privacy notice and intake, and none of their previous answers (NFR-3)

**Given** a session idle longer than `SESSION_IDLE_MINUTES` (default 120, read from the environment, per AD-7)
**When** the in-process periodic sweep runs
**Then** every row belonging to that session (student, profile, programs, interests, courses) is deleted, and its token returns `410`
**And** the sweep is the only code that ages sessions on a timer

**Given** the sweep logic
**When** it is tested
**Then** a test with a controllable clock shows an idle session deleted and an active one kept
**And** `.env.example` lists `SESSION_IDLE_MINUTES`

**Note for Epic 6**: the explicit "end chat" deletion (FR-38) reuses this same deletion function rather than duplicating it — that story comes later since it needs the end-chat UI action to exist first.

## Epic 2: Talk to the advisor about courses

Student has a real, scope-limited conversation — asks about any course/term, checks prerequisite eligibility — with answers rendered as inline components.

### Story 2.1: Scope the advisor to academic advising only

As a student,
I want the advisor to stick to courses, requirements, and scheduling,
So that I can trust it's doing its one job instead of chatting about anything.

**Acceptance Criteria:**

**Given** the current system prompt ("General conversation is welcome")
**When** this story ships
**Then** it is replaced with advising-only scope: courses, prerequisites, requirements, progress, schedules, course planning, and major/minor fit (FR-18, FR-16)

**Given** a question outside that scope
**When** the student asks it
**Then** the advisor declines in one sentence and redirects — to the student's advisor, the Registrar, or back to what it can help with — never answering it

**Given** an open question the professor has raised, still needing real experimentation rather than an invented value (architecture Deferred, AD-5)
**When** this story is planned
**Then** model inference parameters (temperature, top-p, top-k) are tuned and pinned once for both `gemini_client.py` and `openrouter_client.py` — currently neither sets them, so each silently falls through to provider defaults, which could differ between the two providers in ways that matter

### Story 2.2: Look up a course or a term

As a student,
I want to ask about any course or term and get accurate details,
So that I can trust what I'm told instead of double-checking PeopleSoft.

**Acceptance Criteria:**

**Given** a course code and a term
**When** the student asks about it
**Then** the advisor returns title, description, credits, prerequisite text, and every section (meeting days/times, location — may be TBD, instructor, seat counts), naming the term it applies to (FR-9), read through `catalog_store.py` (already created in Epic 1, Story 1.3)

**Given** an ordinary-language term name ("next spring")
**When** it matches more than one term
**Then** the advisor asks which one (FR-10)

**Given** a course or offering that doesn't exist for the requested term, or a code matching multiple courses
**When** the student asks about it
**Then** the advisor says so plainly, or shows all matches and lets the student choose (FR-11)

**Given** seat/waitlist counts
**When** they're shown
**Then** no freshness disclaimer is attached this release — FR-12 is an explicit placeholder in the PRD, deferred to future work and not implemented in this story

### Story 2.3: Check whether I'm eligible for a course

As a student,
I want to know if I meet a course's prerequisites based on what I've taken,
So that I don't waste time considering courses I can't actually take.

**Acceptance Criteria:**

**Given** a course with prerequisite text in `course_advising.db` (`course_prerequisites.enforced_text`)
**When** the student asks about eligibility
**Then** the advisor compares it against their completed/current courses and returns satisfies / partially satisfies / does not satisfy, naming what remains (FR-13)
**And** current/in-progress courses count as "pending completion," not fully met

**Given** a condition the profile can't verify (instructor permission, major membership, class standing, placement)
**When** it appears in the prerequisite text
**Then** it's named as a condition alongside the verdict, never silently treated as met or unmet (FR-14)

**Given** a course with no prerequisite text available
**When** asked about
**Then** the advisor says prerequisites weren't checked, rather than implying eligibility either way (FR-15)

### Story 2.4: See course and eligibility answers as a component, not a wall of text

As a student,
I want course details and eligibility shown clearly, not buried in a paragraph,
So that I can scan the information instead of parsing prose.

**Acceptance Criteria:**

**Given** the `/chat` stream
**When** this story ships
**Then** it carries exactly three event types — `text`, `component`, `error` (AD-3) — and the backend component registry (`server/components/registry.py`) and client registry (`client/src/chat/components/registry.ts`) are created as the single source of truth for every component type, present and future (FR-20)

**Given** a course-lookup or eligibility answer (Stories 2.2/2.3)
**When** the advisor responds
**Then** it calls a dedicated display tool (e.g. `show_course_details`) passing only IDs — never a model-authored display value — and the backend hydrates every rendered field from `catalog_store` before emitting the component event (AD-2)

**Given** a component name the client doesn't recognize
**When** it receives one
**Then** it ignores it rather than erroring

### Story 2.5: Keep talking without repeating myself, and get told plainly when something breaks

As a student,
I want the advisor to remember what I just said, and to fail gracefully instead of showing me an error,
So that the conversation feels natural and trustworthy.

**Acceptance Criteria:**

**Given** an earlier turn in the conversation
**When** the student asks a follow-up ("what about the other section?")
**Then** the advisor understands it without the student repeating context (FR-17) — already true structurally since the client resends full history each request; this story extends that history to represent prior component events as compact text markers (component name + IDs), not full props, when sent to the model (per the architecture's stream-protocol note)

**Given** a tool or data source that returns nothing, or data that's missing
**When** the advisor would otherwise need to guess
**Then** it says the data is unavailable rather than filling the gap (FR-19)

**Given** the model, a tool, or a data source fails
**When** that happens
**Then** the student sees a short, plain-language message and can try again — no stack traces, API errors, or internal identifiers (FR-21)

## Epic 3: Know where I stand on my degree

Student sees progress toward majors/minors, the Gettysburg Curriculum, and graduation requirements.

### Story 3.1: Build the official-requirements knowledge base

As a student,
I want my degree progress to be based on real, official requirement pages rather than guesses,
So that I can actually trust what the advisor tells me about where I stand.

**POST-FINAL AMENDMENT (brownfield re-sync):** this story is partially already built, outside this epic's own sequencing — teammates shipped the CS department's slice ahead of Epic 1/2 being built out, and already wired it into the live chat tool loop. The ACs below describe the real current shape (not a from-scratch build) plus what's left to finish it.

**Acceptance Criteria:**

**Given** the official Gettysburg College website
**When** the ingestion pipeline runs (`scripts/prepare_<department>_knowledge.py` → `scripts/embed_knowledge.py` → `scripts/chroma_knowledge.py`)
**Then** it scrapes requirement pages, embeds them via **Nomic** (`nomic-embed-text-v1.5`, local inference — not Gemini's embedding API, AD-11), and indexes them into `knowledge/chroma/` via ChromaDB (AD-10)
**And** **only the CS department (BA/BS/minor) is done so far** — `scripts/prepare_cs_program_knowledge.py` is the only per-department script that exists; FR-39 requires all majors/minors from day one, so the remaining departments are this story's actual remaining scope, not a new story (matches the PRD's already-logged `[RISK]` under §4.9)

**Given** an embedded record
**When** it is stored
**Then** it retains the exact source page/URL it came from, so any answer can be traced back to it (FR-41)

**Given** this pipeline
**When** it is reviewed
**Then** `scripts/` is its own tree, separate from `build_db.py`; the one live read path is `server/services/program_requirements.py` (AD-1, AD-13) — **already wired into the live chat tool loop** (`server/llm/tools.py`/`prompt.py`), not a future integration step

**Given** the ChromaDB collection this pipeline writes to
**When** it is reviewed
**Then** it already uses one shared collection-name constant (`COLLECTION = "cs-programs"` in `scripts/chroma_knowledge.py`) and an explicit cosine distance metric (`metadata={"hnsw:space": "cosine"}`) — both confirmed already correct, not remaining work
**And** it already blocks ChromaDB's own embedding via a `SuppliedVectors` embedding-function that raises if invoked, forcing Nomic vectors to always be passed in explicitly — confirmed already correct
**And** it never starts ChromaDB's server mode (`chroma run`/`HttpClient`) and never sets `trust_remote_code=True` on any embedding-function config — PersistentClient only (AD-10, CVE-2026-45829)

**Given** two real, live gaps confirmed in the shipped code (not yet fixed)
**When** this story is finished
**Then** `scripts/chroma_knowledge.py`'s `search()`/`open_collection()` are changed to use one cached, module-level collection handle instead of opening a fresh `PersistentClient` on every call — today every live chat turn that triggers this tool reopens one
**And** FR-40's confidence threshold is implemented as one constant applied to each match's `distance` before it's returned — today `search()` returns the nearest passages regardless of how irrelevant they are, with no cutoff at all
**And** `chromadb`/`nomic[local]` are pinned to exact versions in `knowledge/requirements.txt` — currently unpinned

**Given** structured `{course, program, requirement_line}` attribution tuples will be needed later in this epic (AD-9)
**When** `search_program_requirements()` is widened to support that
**Then** it returns ChromaDB's `id` (currently stripped) and a stable `program_id` (currently absent — only `title`/`degree`/`program_type` are returned) alongside the passage text, since the double-counting dedupe and the progress panel can't be built without them
**And** a course-identity-extraction step is added to turn a whole-section passage (which names several courses in prose, not one passage per requirement line) into per-course attributions validated against `course_advising.db` — this is real parsing/validation work, not something "the LLM coerces" for free

**Given** two open questions the professor has raised, still needing real experimentation rather than an invented value (architecture Deferred)
**When** this story's remaining work (additional departments, the AD-9 widening above) is planned
**Then** chunking strategy is revisited — passages are currently whole-section; sliding-window chunking with overlap has been suggested as likely to also ease the course-identity-extraction problem above, but chunk size/overlap aren't chosen yet
**And** the retrieval volume/no-match policy is revisited — `MAX_RESULTS = 3` is currently hardcoded in `server/services/program_requirements.py` with no stated rationale, separate from FR-40's (also still-unimplemented) relevance threshold

### Story 3.2: See my degree progress

As a first-year or sophomore student,
I want to see which requirements I've met, am working on, or still need,
So that I know where I actually stand without reading requirement sheets myself.

**Acceptance Criteria:**

**Given** a student who has completed intake
**When** the progress panel appears (right after intake, per the UJ)
**Then** it lists each applicable requirement — declared/intended major(s)/minor(s), the Gettysburg Curriculum, and graduation requirements — with status **met**, **in progress**, or **not met** (FR-5), rendered as a component per Epic 2's registry (Story 2.4)
**And** every status is reasoned via Story 3.1's vector database, never a hand-authored rule grammar (FR-7)
**And** if the student selected "undecided" for major, major progress shows as not applicable, not empty or missing

**Given** a met or in-progress requirement
**When** it's displayed
**Then** met requirements name the specific completed course(s); in-progress requirements also name the semester/term the course is being taken in

**Given** any progress answer
**When** it's shown
**Then** it carries an explicit disclaimer that it's an estimate, not an official degree audit (FR-8)

**Given** the panel
**When** the student wants it out of the way
**Then** they can open and close it themselves at will (FR-5a)

**Given** a student who entered via the preprompt-exception path (Story 1.2) and has no profile yet
**When** the conversation opens
**Then** the panel does not auto-open, since there's no profile to show — the manual toggle above still works and degrades to the same "undecided"-style display

**Given** a declared or intended major/minor that returns no vector match above the confidence threshold (Story 3.1)
**When** progress is requested
**Then** the advisor says so and asks the student to clarify, rather than silently omitting it (FR-8a)

### Story 3.3: Ask for my progress any time, with nothing counted twice

As a student,
I want to check my progress mid-conversation and trust that one course isn't inflating my status in two places at once,
So that the picture I get is accurate, not just reassuring.

**Acceptance Criteria:**

**Given** any point in the conversation
**When** the student asks for their progress
**Then** the advisor answers, reflecting any profile edits made since (Epic 1, Story 1.4) (FR-6)

**Given** a course that could satisfy both a major/minor requirement and a Gettysburg Curriculum or graduation requirement
**When** progress is computed
**Then** it's allowed to count toward both at once — but satisfies at most one requirement line within the same program (FR-5b)

**Given** this rule
**When** it's implemented
**Then** progress reasoning returns structured `{course: {course_id, code}, program, requirement_line}` tuples (never free prose) as its unit of output, and a deterministic function in `rules/attribution.py` applies the within-program dedupe before the panel renders (AD-9) — this is the first story that creates the narrowed `rules/` package

## Epic 4: Get recommendations and build a shortlist

Student gets fitted course cards with requirement/eligibility badges, marks feedback, builds a shortlist.

### Story 4.1: Get course recommendations that fit me

As a student,
I want course suggestions that match my interests, major, and outstanding requirements,
So that I don't have to guess what's worth considering.

**Acceptance Criteria:**

**Given** a request for recommendations (or the chat proactively offering it)
**When** the advisor responds
**Then** it suggests courses matching stated interests, intended/declared major or minor, and outstanding requirements (Epic 3) — only courses with a section in the target term, never already-completed courses (FR-22)
**And** at least 12 courses are returned whenever that many genuinely exist for the student's term/interests — never padded to hit the count if fewer real matches exist

**Given** a request for recommendations reached before intake is complete (most likely via Story 1.2's preprompt-exception entry path, which leaves the profile unset)
**When** that happens
**Then** the advisor routes to the intake board instead of generating recommendations from no data, returning to the same conversation once intake is complete

**Given** a recommended course
**When** it's displayed as a card (via Epic 2's component registry)
**Then** it shows course code, title, short description, requirement/eligibility badges (from Epic 3's progress and Epic 2's prerequisite verdict), and section info — the list opens with a one-line reason and ends by naming the concrete next action (FR-23, FR-24)

**Given** a course whose prerequisites aren't met
**When** it appears in the list
**Then** it's flagged and ranked after eligible courses, not excluded outright

**Given** no course matches the student's criteria
**When** that happens
**Then** the advisor says so and offers to relax exactly one filter — interest area, requirement, or term (FR-28)

### Story 4.2: Mark recommendations and build my shortlist

As a student,
I want to mark courses as not interested, interested, or definitely taking,
So that my later recommendations and course-set options reflect what I actually want.

**Acceptance Criteria:**

**Given** a course card
**When** the student reacts to it
**Then** exactly three feedback marks are available — not interested / interested / definitely taking — no other action (FR-25)

**Given** marked feedback
**When** later recommendations are generated
**Then** they exclude courses marked "not interested," exclude courses already on the shortlist, and favor courses similar to those marked "interested" (FR-26)

**Given** courses marked "interested" or "definitely taking"
**When** the student asks to see their shortlist
**Then** it shows all of them, at any point in the session — this shortlist is Epic 5's input (FR-27)

### Story 4.3: Look up and add a specific course within my recommendations

As a student,
I want to search for a specific course I'm curious about and add it alongside my suggested recommendations,
So that I'm not limited to only what the system proactively suggested.

**Acceptance Criteria:**

**Given** the recommendation view
**When** the student searches for a course by code or title
**Then** a matching course is added as a full card — the same requirement/eligibility badges, section info, and three feedback marks as any recommended card (FR-23, FR-24, FR-25), hydrated through the same `catalog_store`/prerequisite-verdict path as a suggested card (AD-2) — never a lighter-weight or unchecked placeholder (FR-28a)

**Given** a searched course already present among the current recommendations
**When** it's added
**Then** it's revealed in the existing list rather than duplicated

**Given** a student-added card
**When** the student marks it interested or definitely-taking
**Then** it joins the shortlist exactly as a recommended card would (Story 4.2, FR-27)

## Epic 5: Build my course set and plan my schedule

Student ranks their shortlist, picks a 4- or 5-course load, gets conflict-free candidate sets with a schedule preview.

### Story 5.1: Rank my shortlist and choose my course load

As a student,
I want to rank which shortlisted courses I prefer most, and say whether I'm taking 4 or 5 classes,
So that the course set reflects my own priorities, not an algorithm's guess.

**Acceptance Criteria:**

**Given** a shortlist (Epic 4)
**When** the student is ready to build a set
**Then** they rank the shortlisted courses in order of preference (FR-29)
**And** the ranking view's starting order places courses marked "definitely taking" ahead of ones marked "interested," reflecting stated intent rather than a system-computed priority — the student can still freely reorder from there

**Given** the student is in the middle of ranking or any other step of this flow
**When** they ask the advisor an unrelated course or requirement question
**Then** the advisor answers normally — ranking is not a blocking modal that suspends chat (FR-21a, first verifiable here since Epic 2 had nothing yet that could block)

**Given** the ranking
**When** the chat proceeds
**Then** it asks whether the student wants a 4- or 5-course semester (default 4) and adjusts set size accordingly — this is the only scheduling-preference control in v1 (FR-30)

### Story 5.2: Build a conflict-free course set from my ranking

As a student,
I want my ranked courses assembled into a schedule that doesn't have time conflicts,
So that I don't end up with two classes I can't actually both attend.

**Acceptance Criteria:**

**Given** the ranked list (Story 5.1)
**When** the set is constructed
**Then** it walks the list top to bottom, including each course unless its sections conflict in meeting time with a course already included — a skipped course is reported with the reason and which course it conflicted with (FR-31)

**Given** this logic
**When** it is implemented
**Then** it lives in `server/rules/conflicts.py` — a second module in the `rules/` package Epic 3 (Story 3.3) started, still pure functions, no SQL/LLM/FastAPI, testable from synthetic profiles with no DB or API key (AD-8)

**Given** two sections
**When** conflict is evaluated
**Then** same-day meeting overlap counts as a conflict for lecture and lab sections alike; TBA-time sections are flagged as uncheckable, never silently included or excluded; any lab section may pair with any lecture section of the same course

### Story 5.3: Preview my schedule and see alternatives

As a student,
I want to see my course set on a weekly calendar and compare it against a couple of alternatives,
So that I can pick the version that actually works for me before committing.

**Acceptance Criteria:**

**Given** a constructed course set (Story 5.2)
**When** the student asks to preview it
**Then** it renders as a weekly calendar — course code, title, meeting time, and location per block (FR-32)

**Given** the top-preferred set
**When** candidates are presented
**Then** the advisor also shows 2 alternatives generated by swapping 1 course (Alt 1) and 2 courses (Alt 2) out of the top set for the next-best-ranked shortlisted course(s) not yet included — each independently respects Story 5.2's conflict rule (FR-33)

**Given** any course set or calendar view
**When** it's shown
**Then** it states it's for planning only — it does not register the student, and sections/seats may change before registration (FR-34)

## Epic 6: Take it to my advisor

Student finalizes a set, exports a PDF, and ends the session cleanly.

### Story 6.1: Finalize my course set

As a student,
I want to confirm I'm happy with a course set before anything gets exported,
So that I don't accidentally walk away with the wrong plan.

**Acceptance Criteria:**

**Given** a presented course set (Epic 5)
**When** the student reviews it
**Then** the chat asks whether they like it, and asks them to confirm finalizing it (FR-35)
**And** nothing is exported until that confirmation is given

### Story 6.2: Export my advising report as a PDF

As a student,
I want to download a summary of my progress and course set,
So that I have something concrete to bring to my actual advisor.

**Acceptance Criteria:**

**Given** a finalized course set (Story 6.1)
**When** the student requests it
**Then** a PDF is generated entirely client-side, from component props already in the browser (Epic 2/3/5's rendered data) — no backend route, endpoint, or dependency is involved (AD-12) (FR-36)

**Given** the PDF
**When** it's generated
**Then** it carries the generation date, the term it plans for, and a statement that it's based on self-reported data, supplements official advising, and is not a degree audit
**And** it includes degree progress (with in-progress courses' term, per Epic 3) and the finalized course set — not a separate raw completed/current-course list (FR-37)
**And** it is the only artifact that outlives the session, and only on the student's own device (NFR-3)

### Story 6.3: Wrap up the conversation

As a student,
I want to ask any last questions and end the session cleanly when I'm done,
So that my data doesn't linger longer than it needs to.

**Acceptance Criteria:**

**Given** the export (Story 6.2) has happened
**When** it completes
**Then** the chat asks if the student has any other questions

**Given** the student has none
**When** they confirm
**Then** the chat offers an explicit "end chat" option (FR-38)

**Given** the student chooses to end the chat
**When** that action fires
**Then** it triggers the same session-deletion function Epic 1 (Story 1.5) built for the idle sweep — immediately, not waiting out `SESSION_IDLE_MINUTES`
