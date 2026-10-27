---
title: "CS440 Course Advisor PRD"
status: final
created: 2026-10-19
updated: 2026-10-19
---

# CS440 Course Advisor — PRD

## 0. Document Purpose

This PRD is for the project team (developers splitting epics with no fixed owners), the course instructor/stakeholder evaluating scope, and any future team that inherits this codebase to build a PeopleSoft integration. It is structured around a Glossary-anchored vocabulary, features grouped with functional requirements nested underneath, and assumptions tagged inline and indexed in §8. It builds on `docs/SRS.md` (the team's existing Software Requirements Specification) rather than duplicating it — this document distills and resolves open contradictions from that source into an implementation-ready plan.

## Key Decisions Since the Prior (Oct 7, 2026) PRD

- **Target users narrowed** (§2.2): v1 serves first-year and sophomore students only. The Oct 7 PRD and the original SRS both included upperclass students.
- **Course-set construction** (§4.7, FR-29): the student ranks their own shortlist preferences to build the set. The Oct 7 PRD assumed the system auto-generated candidates from the shortlist and preferences with no manual ranking step.
- **Requirement/prerequisite reasoning** (§4.2 FR-7, §4.9): replaced the Oct 7 architecture's deterministic rule-grammar with a vector database as the **sole** source for major/minor/gen-ed/graduation requirements. A two-source (structured-first/vector-fallback) version considered mid-draft was dropped in favor of one source, since the two-source version left undefined what happens when they disagree.
- **Minors now included** in progress checking (§4.2) — excluded in the Oct 7 PRD for lack of structured data; feasible now that retrieval doesn't require hand-authored rules.
- **Feature 3 (Catalog Lookup) stays purely structured** (§4.3) — a mid-draft version folded it into the vector-reasoning story; corrected, since course/section facts aren't policy text needing retrieval.

## 1. Vision

The Course Advising AI Chatbot is an independent, standalone advising application for Gettysburg College students — built and owned by this team, not by PeopleSoft or the College's IT infrastructure. Its long-term vision extends past this capstone: the system is designed so that a future team can turn it into a PeopleSoft plug-in, replacing today's self-scraped data with an official institutional feed without rearchitecting the product around it.

Because the team has no access to PeopleSoft's actual database, the application replicates PeopleSoft's course and section data structure from what students can see — the public catalog and schedule — producing a self-designed schema that stands in for the real one. That replica *is* the seam: wherever the app reads course or section data, a future integrator swaps the source, not the application logic.

The product is aimed primarily at first-year and sophomore students, who are least familiar with Gettysburg's curriculum and course-selection process. It follows one continuous flow: a short structured intake captures who the student is and where they stand, an open conversation lets them explore courses and requirements naturally, and the session wraps up with an exportable advising report the student brings to a real academic advisor — the system supplements that human conversation; it never replaces it.

## 2. Target User

### 2.1 Jobs To Be Done

- **Primary:** Walk away with a concrete, ready-to-register course lineup — a full 4-class semester schedule plus one or two alternatives per slot — rather than just information or an open-ended conversation.
- Understand, in plain terms, whether I'm actually eligible for the courses I want before I bring them to my advisor.
- Avoid bouncing between PeopleSoft, the College website, and requirement sheets just to answer "what can I take next semester."
- Walk into my advising appointment with something concrete already in hand, instead of empty-handed.

### 2.2 Non-Users (v1)

- **Upperclass students (juniors/seniors)** — out of scope for v1 (see Key Decisions above).
- **Prospective students** — out of scope; the intake assumes completed/current courses to personalize against, which a prospective student doesn't have.
- **Faculty/advisors** — may use the app, but no features are designed or tested for them in v1; the exportable report (§1) is *for* them, not *by* them.

### 2.3 Key User Journeys

- **UJ-1. Mia gets a finalized course set and a PDF to bring to her advisor.**
  - **Persona + context:** Mia, a first-year, undeclared student, on her first visit.
  - **Entry state:** Anonymous, fresh session, no prior data.
  - **Path:**
    1. **Intake (Phase 1):** a structured questionnaire board asks class year; declared/intended major and minor (with "undecided" selectable); interested area of study (dropdown of all College departments, plus a free-text "Other" box); completed courses (optional, can be left blank).
    2. **Progress + chat open (Phase 2):** a sliding panel on the right shows Mia's degree progress; the chat opens, scoped to course-advising questions only, and asks what she wants to do.
    3. The chat offers "get course recommendations" as an option button — the app's main purpose.
    4. Mia gets a scrollable list of recommended course cards; the chat explains the process, and she marks each card *definitely taking* / *interested* / *not interested*, building a shortlist.
    5. From the shortlist, Mia herself **ranks** her preferred courses to help shape a 4-course set. The chat separately asks whether she wants a 5-course semester instead, and adjusts accordingly.
    6. The chat offers to preview the schedule and shows it.
    7. The chat presents her top-preferred course set **plus 2 alternative sets** (3 total candidates).
  - **Climax:** Mia confirms she likes a set and finalizes it — the moment she has an actual, concrete course lineup she's happy with.
  - **Resolution:** The chat offers a PDF export of the finalized set (explicitly framed as the end of the advising process), checks for any remaining questions, and offers an explicit "end chat" option once she has none.

## 3. Glossary

- **Student** — the primary user of the system.
- **Course** — a course in the Gettysburg College curriculum.
- **Course offering / Section** — a particular section of a course offered in a specific academic term.
- **Session** — the scope of one visit; all student data (profile, shortlist, course set) lives only within it.
- **Intake** — the Phase 1 structured questionnaire capturing the student's profile.
- **Profile** — the student's self-reported data: class year, major/minor (or undeclared), interested department(s), completed courses.
- **Progress panel** — the Phase 2 sliding right-side panel showing the student's degree-requirement status.
- **Feedback mark** — one of *definitely taking* / *interested* / *not interested*, applied to a recommended course card.
- **Shortlist** — the set of courses marked *interested* or *definitely taking*.
- **Course set** — a complete proposed semester schedule (4 or 5 courses) built from the shortlist via the student's own ranking.
- **Candidate** — one of up to 3 proposed course sets shown at once (the student's top-preferred, plus 2 alternatives).
- **Advising report** — the exportable PDF summarizing the finalized course set and progress, for the student to bring to a real advisor.

## 4. Features

### 4.1 Intake & Profile

**Description:** At the start of a first visit, the student completes a structured, multiple-choice questionnaire board (Phase 1) before the open conversation begins. It captures class year, declared/intended major(s)/minor(s) (or "undecided"), interested department(s), and completed courses — all answerable without free typing except where noted. Courses are entered by catalog search, not free text, to prevent typos/mismatches. The student can revisit and edit any of these answers later in the session. Realizes UJ-1 (Phase 1).

**Functional Requirements:**

#### FR-1: Structured intake questionnaire

A student with a new session is presented a questionnaire board asking for class year, major(s)/minor(s) (declared, intended, or undecided), interested department(s), and completed/current courses, before the chat opens.

**Consequences (testable):**
- Class year options are limited to First-year and Sophomore (§2.2 — the app does not offer Junior/Senior as intake options, consistent with v1 scope). Class year is mandatory; no other intake field is.
- Major/minor accepts "undecided" as a first-class answer, not just an empty value.
- Interested department(s) is catalog-search-with-autocomplete over every College department, plus a free-text "Other" option (typing a department not on the list and confirming it adds it) — functionally a dropdown-of-every-department-plus-Other, just presented as search-and-pill rather than a browse list (POST-FINAL AMENDMENT: UX decision, see `EXPERIENCE.md`'s Intake board row).
- Completed/current courses can be left entirely blank.
- **Exception:** a student who selects one of the Welcome screen's example preprompt questions skips the intake board entirely and enters the conversation directly, which answers that question. The profile is simply unset for that session (major defaults to "undecided," no class year on record) until the student completes intake some other way; the degree progress panel (FR-5) does not auto-open for this entry path, since there is no profile yet to show progress against. The answer itself states plainly that it's general because no profile exists yet, and offers a direct action back to the intake board; completing intake from there returns the student to the same conversation rather than restarting it.

#### FR-2: Catalog-backed course entry

Courses entered in the intake are chosen from the course catalog (search or browse), never typed freely.

**Consequences (testable):**
- An unrecognized or free-typed course code cannot be submitted.
- Catalog entries that share a course code (e.g. MATH 112 regular vs. Honors) are shown as separate, distinctly labeled options.

#### FR-3: Partial intake allowed

A student can leave any intake question unanswered, except class year (FR-1), and still reach the chat.

#### FR-4: Mid-session profile editing

The student can reopen and change any intake answer during the session; later answers reflect the change immediately.

### 4.2 Degree Progress

**Description:** Immediately after intake (Phase 2), a sliding panel on the right shows the student's progress toward their declared/intended major(s)/minor(s), the Gettysburg Curriculum (gen-ed), and college-wide graduation/degree-completion requirements, labeled as an estimate. The student controls the panel's visibility. Progress and prerequisite determinations are reasoned using a vector database of official requirement content rather than hand-authored deterministic rules. Realizes UJ-1 (Phase 2 panel).

**Functional Requirements:**

#### FR-5: Progress panel shown after intake

Right after intake, the system shows a progress panel listing each applicable requirement — per declared/intended major(s)/minor(s), the Gettysburg Curriculum, and college-wide graduation/degree-completion requirements — with a status: **met**, **in progress** (satisfied only by current/in-progress courses), or **not met**.

**Consequences (testable):**
- If the student selected "undecided" for major, the panel shows gen-ed and graduation-requirement progress only, with major progress marked not applicable rather than empty/missing.
- Does not auto-open for the preprompt entry path (FR-1's exception), since intake was skipped and there is no profile yet to show. The manual toggle (FR-5a) remains available and degrades to the same "undecided"-style display rather than erroring.
- For a met requirement, the panel names the specific completed course(s) that satisfy it. For an in-progress requirement, it also names the semester/term the student is currently taking the course in — not just the course name.

#### FR-5a: Student-controlled panel visibility

The student can open and close the progress panel themselves at will; it is not forced always-open.

#### FR-5b: Double-counting policy

A single completed or in-progress course may count toward a major/minor requirement **and** a Gettysburg Curriculum or graduation requirement at the same time (double-counting allowed across different requirement categories). Within the same program, that course satisfies at most one requirement line (no double-counting within one major, minor, or category).

#### FR-6: Progress available on request in chat

The student can ask for their progress at any point in the conversation, and the answer reflects any profile edits made since (FR-4).

#### FR-7: Requirement reasoning via vector database

Progress and prerequisite determinations are reasoned by the system using a vector database of official major/minor requirement content sourced from the Gettysburg College website — retrieval-augmented reasoning, not a hand-authored deterministic rule grammar.

**Consequences (testable):**
- Every progress and prerequisite answer carries an explicit disclaimer that it is an estimate, not an official determination, and may be incorrect — specifically because this method is reasoning-based rather than deterministic.
- All major/minor/gen-ed/graduation requirement reasoning uses the vector database (FR-39) as its **sole** source — there is no competing structured `program_requirements` table and no priority/fallback logic to maintain (see Key Decisions above).

#### FR-8: Estimate disclaimer

Every progress view states it is an estimate based on self-reported courses and current catalog requirements, and is not an official degree audit.

#### FR-8a: Unrecognized program handling

If the student's declared or intended major/minor returns no vector match above the confidence threshold (FR-40), the system says so and asks the student to clarify, rather than silently presenting a low-confidence nearest-neighbor result as fact.

**Notes:**
- Minors are included in progress checking (see Key Decisions above) — feasible because FR-7's retrieval approach can fetch official minor requirement pages just as it does major pages.

**Reasoning source by feature** (what the table below means at the system level — not every feature draws on the vector database):

| Feature | Reasoning source |
|---|---|
| 2 — Degree Progress | Vector database only |
| 3 — Course & Term Catalog Lookup | Structured (`course_advising.db`) only |
| 4 — Prerequisite Eligibility Checking | Structured (`course_advising.db`) only |
| 5 — Conversational Advisor (major-fit Q&A) | Vector database |
| 9 — Requirement & Prerequisite Data | Vector database (the source Feature 2/5 draw from) |

### 4.3 Course & Term Catalog Lookup

**Description:** The student can ask about any course or term in natural language. This feature answers from the structured catalog database (`course_advising.db`) only — course titles, descriptions, credits, and section schedules are stored facts, not policy text requiring retrieval or interpretation, so the vector database (Features 2/9) plays no role here (see Key Decisions above).

**Functional Requirements:**

#### FR-9: Course and term lookup

Given a course code and a term, the system returns the course's title, description, credits, prerequisite text, and every section with its meeting days/times, location (which may be TBD if not yet scheduled), instructor, and seat counts. Every answer names the term it applies to.

#### FR-10: Semester names resolve to terms

The student can name a term in ordinary words ("Fall 2026," "next spring"). If a name matches more than one term, the system asks which one.

#### FR-11: Honest absence and ambiguity

If a course doesn't exist, or has no sections in the requested term, the system says so plainly. If a code matches more than one course (e.g. MATH 112 regular vs. Honors), it shows all matches and lets the student choose.

#### FR-12: Seat data freshness — *placeholder*

Deferred to future work; not specified in this PRD.

### 4.4 Prerequisite Eligibility Checking

**Description:** For any course the student asks about, the system compares its prerequisites against the student's completed and current courses, reasoning over the existing prerequisite text already stored in `course_advising.db` (`course_prerequisites.enforced_text`) — free text the model interprets, not a vector-retrieval lookup (the vector database, Feature 9, covers major/minor/gen-ed/graduation policy pages, not course prerequisites). The verdict is an estimate because the model is interpreting free text, not because of retrieval uncertainty.

**Functional Requirements:**

#### FR-13: Prerequisite verdict

For any course, the system compares the student's completed/current courses against that course's prerequisites and returns one of: **satisfies**, **partially satisfies**, or **does not satisfy** — plus which specific prerequisites remain outstanding.

**Consequences (testable):**
- Current/in-progress courses count toward prerequisites for a future term, marked "pending completion."
- The verdict carries the same estimate disclaimer as progress (Feature 2, FR-8) — not a guarantee of registration eligibility, which PeopleSoft decides.

#### FR-14: Non-verifiable conditions flagged separately

Prerequisites the system cannot check from the profile — instructor permission, major membership, class standing, placement results — are named as conditions that apply in addition to the verdict. They are never silently treated as met or unmet.

#### FR-15: No data, no verdict

If a course's prerequisite text can't be found or reasoned over, the system says prerequisites weren't checked and shows whatever raw prerequisite text is available, rather than implying eligibility either way.

### 4.5 Conversational Advisor

**Description:** The chat is the main interface after intake. It answers natural-language academic-advising questions, retrieves only what each question needs rather than loading everything into context, remembers the conversation within the session, and declines anything outside advising scope. Realizes UJ-1 (Phase 2).

**Functional Requirements:**

#### FR-16: Natural-language advising Q&A

The student can ask about courses, prerequisites, requirements, progress, schedules, and major/program fit (e.g. "what major should I do based on my interests?") in their own words. The system retrieves only the data each question needs through tool calls, rather than holding the entire dataset in context.

**Consequences (testable):**
- Major/program-fit questions are reasoned the same way as other requirement content (FR-7's retrieval-augmented approach) — matching stated interests against major descriptions/requirements, not a separate recommendation engine.

#### FR-17: Conversational context within the session

The advisor remembers earlier turns and the student's profile for the whole session, so follow-ups ("what about the other section?", "does that count for my major?") are understood without repeating anything.

#### FR-18: Advising-only scope

The advisor answers academic-advising questions only — courses, prerequisites, requirements, progress, schedules, course planning, and major/minor fit based on interests. Everything else is declined in one sentence and redirected (to the student's advisor, the Registrar, or back to what it can help with).

#### FR-19: No fabrication

When a tool or data source returns nothing, or data is missing, the advisor says so rather than filling the gap.

#### FR-20: Interactive components inline

Beyond text, the advisor can place interactive components inline in the conversation — course cards (Feature 6), the course-set/schedule view (Feature 7), and the advising report (Feature 8). Actions taken in a component are visible to the advisor on its next turn.

#### FR-21: Plain-language failure

If the model, a tool, or a data source fails, the student sees a short, plain-language message and can try again — no stack traces, API errors, or internal identifiers shown.

#### FR-21a: Advisor stays available during structured phases

The Conversational Advisor remains available throughout the Course Set Builder phase (Feature 7) — the student can ask free-form course/requirement questions at any point while ranking or building their set. It is not a blocking modal wizard that suspends chat.

### 4.6 Course Recommendations & Shortlist

**Description:** On request (or offered proactively by the chat per UJ-1), the system suggests courses matching the student's interests, major/minor, and outstanding requirements, presented as a scrollable list of course cards. The student marks each with exactly one of three feedback controls, building a shortlist that later feedback refines.

**Functional Requirements:**

#### FR-22: Fitted recommendations

The system suggests courses matching the student's stated interests, intended/declared major or minor, and outstanding requirements (Feature 2). It recommends only courses with at least one section in the target term, and never courses the student has already completed.

**Consequences (testable):**
- A recommendation batch returns at least 12 courses whenever at least 12 eligible-or-flaggable matches exist for the student's term/interests; if fewer than 12 genuinely exist, the system returns what it has rather than padding the list, and FR-28's "nothing fits" framing does not apply as long as at least one match exists.
- Requires a completed intake (FR-1). If the student requests recommendations before completing intake — most likely via the preprompt entry path's lack of a profile — the system routes to the intake board instead of generating recommendations from no data, returning to the same conversation once intake is complete.

#### FR-23: Requirement and eligibility flags

Each recommended course shows which outstanding requirements it would satisfy (as badges) and its prerequisite verdict (Feature 4). Courses whose prerequisites are not met are flagged and listed after eligible ones.

#### FR-24: Course cards

Recommendations appear as a scrollable list of cards. Each shows course code, title, short description, requirement/eligibility badges, and section info (days/times, location, instructor, seats). The list opens with a one-line reason for the suggestions and ends by naming the concrete next action available: check the shortlist for scheduling conflicts (Feature 7), or view the current set as a weekly schedule (FR-32).

#### FR-25: Three feedback marks

Every card has exactly three feedback marks: **not interested**, **interested**, **definitely taking** — no other action (no separate "Add to Plan").

#### FR-26: Feedback refines later recommendations

Later recommendations in the session exclude courses marked "not interested," exclude courses already on the shortlist, and favor courses similar to those marked "interested."

#### FR-27: The shortlist

The shortlist is every course marked "interested" or "definitely taking," regardless of whether it came from the system's suggestions or a student-initiated lookup (FR-28a). The student can ask to see it at any time; Feature 7 uses it as its input.

#### FR-28: Nothing fits

If no course matches the student's criteria, the advisor says so and offers to relax exactly one filter at the student's choice: interest area, outstanding requirement, or term.

#### FR-28a: Student-initiated course lookup within recommendations

Within the recommendation view, the student can search for a specific course by code or title and add it alongside the suggested cards, rather than being limited to what the system proactively suggested (POST-FINAL AMENDMENT: UX decision, see `EXPERIENCE.md`'s Course cards row).

**Consequences (testable):**
- A looked-up course is added as a full course card — the same requirement/eligibility badges (FR-23), section info (FR-24), and three feedback marks (FR-25) as any recommended card — reasoned the same way as a recommended course (Features 3/4), never a lighter-weight or unchecked placeholder.
- A course already present in the current batch is revealed rather than duplicated.
- Marking a student-added card interested/definitely-taking adds it to the shortlist (FR-27) exactly as a recommended card would.

### 4.7 Course Set Builder

**Description:** From the shortlist, the student ranks their preferred courses; the system uses that ranking (not an automatic solver) to build a conflict-free course set, respects a 4- vs. 5-course load choice, previews the resulting weekly schedule, and presents the student's top set plus 2 alternatives.

**Functional Requirements:**

#### FR-29: Shortlist ranking

The student ranks the courses on their shortlist (Feature 6) in order of preference.

**Consequences (testable):**
- The ranking view's starting order places every course marked "definitely taking" ahead of courses marked "interested" (POST-FINAL AMENDMENT: UX decision, see `EXPERIENCE.md`'s Shortlist ranking row) — reflecting the student's own stated intent, not a system-computed priority. This is only the starting point; the student can freely reorder from there, including moving a "definitely taking" course anywhere.

#### FR-30: Course-count choice

The chat asks whether the student wants a 4- or 5-course semester (default 4) and adjusts set size accordingly. This is the only scheduling preference control in v1 — no finer-grained day/time preferences, avoided slots, or minimum-gap controls.

#### FR-31: Conflict-aware set construction

The system builds the course set by walking the ranked list top to bottom, including each course unless its sections conflict in meeting time with a course already included in the set. A skipped course is reported to the student with the reason (time conflict) and which course it conflicted with.

**Consequences (testable):**
- Two sections conflict when their meetings overlap on the same day; this applies to lecture and lab sections alike.
- Sections with TBA meeting times cannot be conflict-checked and are reported as such rather than silently included or excluded.
- For a course requiring a lab, any lab section may pair with any lecture section of that course (no data linking specific lab/lecture pairs).

#### FR-32: Schedule preview

On request, the chat shows the current course set as a weekly calendar — course code, title, meeting time, and location per block.

#### FR-33: Three candidate sets

The system presents the student's top-preferred course set plus 2 alternative sets (3 total), generated by swapping courses out of the top set for the next-best-ranked shortlisted course(s) not yet included: Alternative 1 swaps exactly 1 course, Alternative 2 swaps exactly 2 courses. Each candidate independently respects FR-31's conflict rule.

#### FR-34: Planning-only disclaimer

Every course set and calendar view states it is for planning only, does not register the student, and that sections/seats may change before registration.

### 4.8 Advising Report Export

**Description:** Once the student finalizes a course set, the chat confirms, offers a PDF export framed as the end of the advising process, then checks for remaining questions before offering to end the session.

**Functional Requirements:**

#### FR-35: Finalization confirmation

The chat asks whether the student likes the presented set, and asks them to confirm finalizing it before anything is exported.

#### FR-36: PDF export

Once the set is finalized, the student can export it as a PDF. This is explicitly framed as the end of the advising process.

**Consequences (testable):**
- The PDF carries the generation date, the term it plans for, and a statement that it is based on self-reported data, supplements (not replaces) official advising, and is not a degree audit.
- The PDF is the only artifact that outlives the session — nothing else persists after the tab closes.

#### FR-37: Report contents

The report includes the student's degree progress (Feature 2, including in-progress courses with their semester/term) and the finalized course set. It does not separately list raw completed/current courses — that detail lives in the progress view, not duplicated here.

#### FR-38: Post-export continuation

After offering the export, the chat asks if the student has any other questions. If not, it offers an explicit option to end the chat.

### 4.9 Structured Requirement & Prerequisite Data

**Description:** The data foundation Feature 2 reasons over. All majors and minors are covered from day one via a single source — the vector database (see Key Decisions above) — rather than a dual structured/vector system. Every answer sourced from it carries an estimate disclaimer (FR-8), which is what makes a single source sufficient. Official requirement pages (majors, minors, the Gettysburg Curriculum, graduation requirements) are scraped from the Gettysburg College website and embedded into this vector database. Course-level prerequisite text is a separate, already-built structured source (`course_advising.db`'s `course_prerequisites.enforced_text`) that Feature 4 reads directly — it is not part of this vector pipeline.

**Functional Requirements:**

#### FR-39: Vector database of official requirement pages

Pages for every major, minor, the Gettysburg Curriculum, and graduation requirements are scraped from the official website and embedded into a vector database, each record retaining which page/URL it came from. All majors and minors are covered from day one; none are deferred to a later phase.

#### FR-40: Confidence threshold for "not found"

Retrieval against the vector database (FR-39) defines a minimum similarity/confidence threshold. A query scoring below that threshold is treated as "no match" (feeding FR-8a's unrecognized-program handling) rather than returning the nearest neighbor as if it were a real match. This is the vector database's sole lookup mechanism (FR-7) — there is no separate structured requirement table to prioritize over it.

#### FR-41: Traceability

Any answer sourced from the vector database can be traced back to the specific page it came from, so a discrepancy can be checked against the original source.

**Notes:**
- `[RISK]` Scraping and embedding requirement pages for all ~35+ majors/minors by day one has no assigned owner or effort estimate under the team's no-fixed-owners structure, and no stated fallback if coverage is incomplete by the time Feature 2/4 testing starts. Revisit condition: if full coverage isn't achieved by the sprint-planning checkpoint, fall back to prioritizing the majors/minors actually used in the §7 synthetic test profiles first.

## 5. Non-Goals (Explicit)

- Not an official degree audit; does not replace a human academic advisor.
- Does not register students for courses — planning only; registration stays the student's responsibility via PeopleSoft.
- No support for upperclass (junior/senior) or prospective students in v1.
- No authentication, login, or persistent accounts across visits.
- No fine-grained schedule preferences (specific times, avoided slots, minimum gaps) — only the 4-vs-5 course-count toggle (FR-30).
- No specific lab/lecture section pairing data — any lab pairs with any lecture of the same course (FR-31).
- No separate "Add to Plan" action — exactly three feedback marks (FR-25).
- No seat-availability freshness disclaimer in v1 (FR-12, deferred to future work).
- No mobile-responsive layout in v1 — desktop only (confirmed; mobile is a stretch goal if time permits).
- No defensive handling for a non-student visitor (faculty, parent, prospective student) running the intake — the app assumes whoever completes it is a current first-year/sophomore student; no identity check exists given the no-auth design (NFR-3).
- No persistent, reachable-anytime help/FAQ panel or dedicated onboarding tutorial in v1 — the chat's inline explanations (e.g. UJ-1's walkthrough before recommendations) are the only onboarding mechanism. The privacy notice (Constraints — Privacy) remains the one exception, shown before intake.

## 6. MVP Scope

**In scope:** Features 1–9 as drafted in §4 — intake/profile, degree progress (including the Gettysburg Curriculum, minors, and graduation requirements), course/term lookup, prerequisite checking, scope-limited conversational advisor (including major-fit questions), course recommendations and shortlist, course-set builder (ranking, conflict detection, and 3 candidates), PDF export and end-of-chat flow, and the vector-database foundation covering all majors/minors from day one. **Out of scope:** everything listed in §5 Non-Goals.

## 7. Success Metrics

**Primary**
- **SM-1**: 100% of the hand-built synthetic student profiles (e.g. "Mia: first-year, undeclared, interested in CS and Econ, no courses taken") complete the full flow — intake → recommendations → finalized course set → PDF export — producing the manually verified correct answer at each step, with nothing fabricated. Validates Features 1, 2, 4, 6, 7, 8.

**Counter-metrics (do not optimize)**
- **SM-C1**: One synthetic profile is held out — never examined during development — and tested only at the end. It must also complete the flow correctly. Counterbalances SM-1 by guarding against tuning the system only to the known development profiles rather than genuinely generalizing.

**Notes:**
- This PRD measures flow-correctness only — whether the system produces the right answer — not outcome/adoption metrics (whether students or advisors actually find the exported report useful, or whether using the tool changes behavior). That's an explicit scope choice for this MVP pass, not an oversight; a pilot stage would need outcome metrics of its own.
- Features 3 (Catalog Lookup) and 5 (Conversational Advisor) have no dedicated success metric — they're exercised as dependencies of SM-1's end-to-end flow rather than measured standalone.

## Cross-Cutting NFRs

- **NFR-1:** A processing/loading indicator appears within 1 second of sending a message or acting on a component.
- **NFR-2:** Replies stream as they're produced.
- **NFR-3:** No student data (profile, shortlist, course set, conversation) persists beyond the session; the PDF (Feature 8) is the only exception, and lives only on the student's device.
- **NFR-4:** The model receives only the information the current question needs — the full profile isn't attached to every request by default.
- **NFR-5:** All traffic uses HTTPS; no API keys or credentials reach the client.
- **NFR-6:** The app does not crash on invalid input or an unavailable data source — it shows a plain-language message (FR-21) and preserves the session.
- **NFR-7:** v1 supports current desktop versions of Chrome, Firefox, Safari, and Edge. No mobile-responsive layout in v1 (§5).
- **NFR-8:** The interface feels like a modern AI chat application — continuous conversation, streamed replies (NFR-2), and animated transitions as components (progress panel, cards, calendar, dialogs) appear or update. Specific visual treatment is a UX/frontend concern (an existing frontend mockup — not yet pulled into this branch — may already define it); this NFR states the capability-level expectation only.
- **NFR-9:** The chat, course cards, progress panel, course-set/calendar view, and advising report share one consistent visual design. Like NFR-8, the specific design system/style guide is a UX/frontend artifact (potentially the existing, not-yet-pulled mockup) — this NFR states the capability-level expectation only, not a testable bound of its own.
- **NFR-10:** Every interactive control (feedback marks, ranking, finalize/export actions) is clearly labeled and identifiable as interactive.

**Notes:**
- `[NOTE FOR PM]` QA implication of the vector-DB pivot (FR-7): outputs aren't guaranteed identical run to run, since reasoning is retrieval-augmented (RAG) rather than deterministic rule evaluation. Testing strategy likely needs to shift toward evaluation-style spot-checks against an expected-answer set (per §7's synthetic profiles) rather than exact-match assertions. Flagged for architecture, not decided here.

## Constraints and Guardrails — Privacy

- A privacy notice is shown before intake begins: data is self-reported, used only for this session, and deleted when the session ends; only what's needed for the current question is sent to the model provider.
- No access to any official academic record — self-reported data only, not validated against an authoritative source.
- No opt-in save exists in v1 — every session is fully ephemeral except the exported PDF (Feature 8).

## 8. Open Questions & Assumptions — Status

No discovery-stage open questions or `[ASSUMPTION]` tags remain — every tension surfaced during this PRD pass (mobile scope, double-counting policy, success metrics, and all others logged in `.memlog.md`) was explicitly resolved with the user rather than left pending or silently assumed. Seat-data freshness (FR-12) is a logged Non-Goal (§5), not an open question.

One **live execution risk** is tracked, not resolved: Feature 9's data-engineering lift (scraping/embedding all majors/minors by day one) has no assigned owner or effort estimate — see the `[RISK]` note under §4.9.
