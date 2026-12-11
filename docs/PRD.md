---
title: "CS440 Course Advisor PRD"
status: final
created: 2026-10-19
updated: 2026-10-19
---

# CS440 Course Advisor — PRD

## 0. Document Purpose

This PRD is for the project team, the course instructor/stakeholder evaluating scope, and any future team that inherits this codebase to build a PeopleSoft integration. It is structured around a Glossary-anchored vocabulary, with features grouped and functional requirements nested underneath.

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

- **Prospective students** — out of scope; the intake assumes completed/current courses to personalize against, which a prospective student doesn't have.
- **Faculty/advisors** — may use the app, but no features are designed or tested for them in v1; the exportable report (§1) is *for* them, not *by* them.

**AMENDMENT:** Upperclass students (juniors/seniors) are no longer a non-user — the shipped intake supports all five class years (Incoming Student, First-year, Sophomore, Junior, Senior; see FR-1).

### 2.3 Key User Journeys

- **UJ-1. Mia gets a course Plan and a PDF to bring to her advisor.**
  - **Persona + context:** Mia, a first-year, undeclared student, on her first visit.
  - **Entry state:** Anonymous, fresh session, no prior data.
  - **Path:**
    1. **Intake (Phase 1):** a structured questionnaire board asks class year; declared/intended major and minor (with "undecided" selectable); interested area of study (dropdown of all College departments, plus a free-text "Other" box); completed courses (optional, can be left blank).
    2. **Progress + chat open (Phase 2):** a sliding panel on the right shows Mia's degree progress; the chat opens, scoped to course-advising questions only, and asks what she wants to do.
    3. The chat suggests getting course recommendations in its reply — the app's main purpose — as plain text; there's no dedicated option button for this today.
    4. Mia gets a scrollable list of recommended course cards; the chat explains the process. Each card has a direct **Add to plan** control and a separate **Add as an alternative** control — there's no shortlist or ranking step in between.
    5. As Mia adds courses, her Plan (a fixed 4-course week) checks each new course against everything already in it and flags a scheduling conflict the moment one exists, naming which course it clashes with — rather than deferring that check to a later build step. Anything she wants as a backup instead goes into a separate alternatives list she can swap in later.
    6. The chat offers to preview the schedule and shows it.
    7. The chat shows Mia her actual Plan — the courses she chose herself — plus whatever she's holding in alternatives, rather than system-generated alternative schedules.
  - **Climax:** Mia has a conflict-free Plan she's happy with — the moment she has an actual, concrete course lineup in hand.
  - **Resolution:** The chat offers a PDF export of the Plan (explicitly framed as the end of the advising process) and checks for any remaining questions. The session itself just ends when she leaves or goes idle — there's no explicit "end chat" action yet (see FR-38).

## 3. Glossary

- **Student** — the primary user of the system.
- **Course** — a course in the Gettysburg College curriculum.
- **Course offering / Section** — a particular section of a course offered in a specific academic term.
- **Session** — the scope of one visit; student data (profile, Plan, conversation) lives in the browser for that visit (see NFR-3), not server-side.
- **Intake** — the Phase 1 structured questionnaire capturing the student's profile.
- **Profile** — the student's self-reported data: class year, major/minor (or undeclared), interested department(s), completed courses.
- **Progress panel** — the Phase 2 sliding right-side panel showing the student's degree-requirement status.
- **Plan** — the student's live weekly schedule, fixed at 4 courses, built by adding courses directly from a recommendation or lookup card (no shortlist or ranking step); each addition is conflict-checked against the Plan in real time.
- **Alternative** — a backup course the student holds alongside the Plan (not one of its 4 active slots) that can be swapped in later.
- **Advising report** — the exportable PDF summarizing the student's Plan and progress, for the student to bring to a real advisor.

## 4. Features

### 4.1 Intake & Profile

**Description:** At the start of a first visit, the student completes a structured, multiple-choice questionnaire board (Phase 1) before the open conversation begins. It captures class year, declared/intended major(s)/minor(s) (or "undecided"), interested department(s), and completed courses — all answerable without free typing except where noted. Courses are entered by catalog search, not free text, to prevent typos/mismatches. The student can revisit and edit any of these answers later in the session. Realizes UJ-1 (Phase 1).

**Functional Requirements:**

#### FR-1: Structured intake questionnaire

A student with a new session is presented a questionnaire board asking for class year, major(s)/minor(s) (declared, intended, or undecided), interested department(s), and completed/current courses, before the chat opens.

**Consequences (testable):**
- Class year options are Incoming Student, First-year, Sophomore, Junior, and Senior (`client/src/session/classYears.ts`). Class year is mandatory. Sophomore, Junior, and Senior additionally require **both** at least one completed/current course **and** at least one declared/intended major on file before Continue is enabled (`CLASS_YEARS_REQUIRING_COURSES`, `IntakeBoard.tsx`'s `majorsRequired`/`coursesRequired`) — a profile at that class year with zero courses or no major isn't a believable advising starting point the way it is for a brand-new First-year.
- Major/minor accepts "undecided" as a first-class answer (shown as placeholder text, not a pill, until at least one is picked) **only for Incoming Student and First-year** — Sophomore/Junior/Senior must pick at least one major before Continue is enabled, per the rule above.
- Interested department(s) is catalog-search-with-autocomplete over every College department, plus a free-text "Other" option (typing a department not on the list and confirming it adds it) — functionally a dropdown-of-every-department-plus-Other, just presented as search-and-pill rather than a browse list (see `EXPERIENCE.md`'s Intake board row for the UI treatment).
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
- All major/minor/gen-ed/graduation requirement reasoning uses the vector database (FR-39) as its **sole** source — there is no competing structured `program_requirements` table and no priority/fallback logic to maintain.

#### FR-8: Estimate disclaimer

Every progress view states it is an estimate based on self-reported courses and current catalog requirements, and is not an official degree audit.

#### FR-8a: Unrecognized program handling

If the student's declared or intended major/minor returns no vector match above the confidence threshold (FR-40), the system says so and asks the student to clarify, rather than silently presenting a low-confidence nearest-neighbor result as fact.

**Notes:**
- Minors are included in progress checking — feasible because FR-7's retrieval approach can fetch official minor requirement pages just as it does major pages.

**Reasoning source by feature** (what the table below means at the system level — not every feature draws on the vector database):

| Feature | Reasoning source |
|---|---|
| 2 — Degree Progress | Vector database only |
| 3 — Course & Term Catalog Lookup | Structured (`course_advising.db`) only |
| 4 — Prerequisite Eligibility Checking | Structured (`course_advising.db`) only |
| 5 — Conversational Advisor (major-fit Q&A) | Vector database |
| 9 — Requirement & Prerequisite Data | Vector database (the source Feature 2/5 draw from) |

### 4.3 Course & Term Catalog Lookup

**Description:** The student can ask about any course or term in natural language. This feature answers from the structured catalog database (`course_advising.db`) only — course titles, descriptions, credits, and section schedules are stored facts, not policy text requiring retrieval or interpretation, so the vector database (Features 2/9) plays no role here.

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

The Conversational Advisor remains available throughout the Your Plan phase (Feature 7) — the student can ask free-form course/requirement questions at any point while adding to or rearranging their Plan. It is not a blocking modal wizard that suspends chat.

### 4.6 Course Recommendations & Plan Entry

**Description:** On request (or offered proactively by the chat per UJ-1), the system suggests courses matching the student's interests, major/minor, and outstanding requirements, presented as a scrollable list of course cards. Each card has a direct **Add to plan** control and a separate **Add as an alternative** control — there is no shortlist or feedback-marking step; a course goes straight into the student's Plan (Feature 4.7) or alternatives list the moment the student acts on it.

**Functional Requirements:**

#### FR-22: Fitted recommendations

The system suggests courses matching the student's stated interests, intended/declared major or minor, and outstanding requirements (Feature 2). It recommends only courses with at least one section in the target term, and never courses the student has already completed.

**Consequences (testable):**
- A recommendation batch returns at least 12 courses whenever at least 12 eligible-or-flaggable matches exist for the student's term/interests; if fewer than 12 genuinely exist, the system returns what it has rather than padding the list, and FR-28's "nothing fits" framing does not apply as long as at least one match exists.
- Requires a completed intake (FR-1). If the student requests recommendations before completing intake — most likely via the preprompt entry path's lack of a profile — the system routes to the intake board instead of generating recommendations from no data, returning to the same conversation once intake is complete.

#### FR-23: Requirement and eligibility flags

Each recommended course shows which outstanding requirements it would satisfy (as badges) and its prerequisite verdict (Feature 4). Courses whose prerequisites are not met are flagged and listed after eligible ones.

#### FR-24: Course cards

Recommendations appear as a scrollable list of cards. Each shows course code, title, short description, requirement/eligibility badges, and section info (days/times, location, instructor, seats). The list opens with a one-line reason for the suggestions and ends by naming the concrete next action available: add a course straight to the Plan, or view the current Plan as a weekly schedule (FR-32).

#### FR-25: Direct plan and alternative actions

Every card has exactly two actions: **Add to plan** and **Add as an alternative** — no intermediate feedback-marking or shortlist step. A course already in the Plan or alternatives shows the inverse action (move/remove) instead of the add action.

#### FR-26: Plan membership refines later recommendations

Later recommendations in the session exclude courses already added to the Plan or alternatives, and never repeat a course the student has already completed.

#### FR-27: The Plan

The Plan is the set of courses the student has added via **Add to plan** — a live weekly schedule, fixed at 4 courses, independent of whether the course came from the system's suggestions or a student-initiated lookup (FR-28a). The student can view it at any time; Feature 4.7 operates directly on it.

#### FR-28: Nothing fits

If no course matches the student's criteria, the advisor says so and offers to relax exactly one filter at the student's choice: interest area, outstanding requirement, or term.

#### FR-28a: Student-initiated course lookup within recommendations

Within the recommendation view, the student can search for a specific course by code or title and add it alongside the suggested cards, rather than being limited to what the system proactively suggested (see `EXPERIENCE.md`'s Course cards row for the UI treatment).

**Consequences (testable):**
- A looked-up course is added as a full course card — the same requirement/eligibility badges (FR-23), section info (FR-24), and direct plan/alternative actions (FR-25) as any recommended card — reasoned the same way as a recommended course (Features 3/4), never a lighter-weight or unchecked placeholder.
- A course already present in the current batch is revealed rather than duplicated.
- Adding a student-added card to the Plan or alternatives (FR-25) works exactly as it would for a recommended card.

### 4.7 Your Plan

**Description:** The student builds their own schedule by adding courses directly to the Plan from a recommendation or lookup card (Feature 4.6) — there is no ranking step and no system-generated candidate set. The Plan holds a fixed 4-course week; each addition is checked in real time against every course already in the Plan, and a conflicting section is flagged immediately rather than discovered later. A separate alternatives list holds backup courses the student can swap in.

**Functional Requirements:**

#### FR-29: Direct plan entry, no ranking step

Courses enter the Plan directly from a recommendation or lookup card's **Add to plan** action (Feature 4.6) — there is no separate ranking view and no system-computed priority order. The student controls Plan membership entirely through these direct add/remove actions.

#### FR-30: Fixed four-course week

The Plan holds exactly 4 courses at a time. There is no 4-vs-5 course-count toggle or other scheduling-preference control in the current build — a student wanting to hold a 5th course for later uses the alternatives list instead (FR-33).

#### FR-31: Real-time conflict detection

Each time a course is added to the Plan, the system checks its sections against every course already in the Plan and flags a time conflict immediately — rather than computing conflicts once over a ranked list. A conflicting addition is reported to the student with which existing Plan course it conflicts with, and the student decides whether to proceed anyway, swap sections, or hold it as an alternative instead.

**Consequences (testable):**
- Two sections conflict when their meetings overlap on the same day; this applies to lecture and lab sections alike.
- Sections with TBA meeting times cannot be conflict-checked and are reported as such rather than silently included or excluded.
- For a course requiring a lab, any lab section may pair with any lecture section of that course (no data linking specific lab/lecture pairs).

#### FR-32: Schedule preview

On request, the chat shows the current Plan as a weekly calendar — course code, title, meeting time, and location per block.

#### FR-33: Alternatives instead of system-generated candidates

Rather than the system generating multiple full alternative schedules, the student holds backup courses directly in an alternatives list (distinct from the 4-course Plan) via each card's **Add as an alternative** action, and can swap an alternative into the Plan at any time. There is no top-set-plus-2-alternates computation.

#### FR-34: Planning-only disclaimer

Every Plan and calendar view states it is for planning only, does not register the student, and that sections/seats may change before registration.

### 4.8 Advising Report Export

**Description:** The student can export their current Plan as a PDF at any time via a direct **Download PDF** control (`PlanPdfButton.tsx`) — **AMENDMENT:** there is no finalization/confirmation gate before export in the current build; the Plan is always live and exportable as-is, not a two-step "confirm, then export" flow.

**Functional Requirements:**

#### FR-35: Direct export, no finalization gate

**Retired as originally written:** the chat does not ask the student to "confirm finalizing" a set before export. The student exports their current Plan directly, whatever state it's in, via the Download PDF control.

#### FR-36: PDF export

The student can export their current Plan as a PDF at any point. The chat still frames export as a natural end-of-advising-process action when it comes up in conversation, but nothing blocks exporting earlier.

**Consequences (testable):**
- The PDF carries the generation date, the term it plans for, and a statement that it is based on self-reported data, supplements (not replaces) official advising, and is not a degree audit.
- The PDF (and the separate emailed intake-export, `server/services/email.py`) are the two ways data leaves the browser by the student's own action; chat and Plan otherwise persist only in the browser's `sessionStorage` for that tab (see NFR-3), not after the tab closes.

#### FR-37: Report contents

The report includes the student's degree progress (Feature 2, including in-progress courses with their semester/term) and their current Plan. It does not separately list raw completed/current courses — that detail lives in the progress view, not duplicated here.

#### FR-38: Post-export continuation

**Not yet implemented:** there is no explicit "end chat" action in the current build — a session simply ends when the student closes the tab or goes idle (`SESSION_IDLE_MINUTES`). This FR is kept here as a known gap rather than removed, since an explicit end-of-session action was part of the original intent and may still be worth building.

### 4.9 Structured Requirement & Prerequisite Data

**Description:** The data foundation Feature 2 reasons over. All majors and minors are covered from day one via a single source — the vector database — rather than a dual structured/vector system. Every answer sourced from it carries an estimate disclaimer (FR-8), which is what makes a single source sufficient. Official requirement pages (majors, minors, the Gettysburg Curriculum, graduation requirements) are scraped from the Gettysburg College website and embedded into this vector database. Course-level prerequisite text is a separate, already-built structured source (`course_advising.db`'s `course_prerequisites.enforced_text`) that Feature 4 reads directly — it is not part of this vector pipeline.

**Functional Requirements:**

#### FR-39: Vector database of official requirement pages

Pages for every major, minor, the Gettysburg Curriculum, and graduation requirements are scraped from the official website and embedded into a vector database, each record retaining which page/URL it came from. All majors and minors are covered from day one; none are deferred to a later phase.

#### FR-40: Confidence threshold for "not found"

Retrieval against the vector database (FR-39) defines a minimum similarity/confidence threshold. A query scoring below that threshold is treated as "no match" (feeding FR-8a's unrecognized-program handling) rather than returning the nearest neighbor as if it were a real match. This is the vector database's sole lookup mechanism (FR-7) — there is no separate structured requirement table to prioritize over it.

#### FR-41: Traceability

Any answer sourced from the vector database can be traced back to the specific page it came from, so a discrepancy can be checked against the original source.

**Notes:**
- **Risk:** Scraping and embedding requirement pages for all ~35+ majors/minors by day one has no stated fallback if coverage is incomplete by the time Feature 2/4 testing starts. If full coverage isn't achieved in time, fall back to prioritizing the majors/minors actually used in the §7 synthetic test profiles first.

## 5. Non-Goals (Explicit)

- Not an official degree audit; does not replace a human academic advisor.
- Does not register students for courses — planning only; registration stays the student's responsibility via PeopleSoft.
- No support for prospective students in v1.
- No authentication, login, or persistent accounts across visits.
- No fine-grained schedule preferences (specific times, avoided slots, minimum gaps) and no 4-vs-5 course-count toggle — the Plan is a fixed 4-course week (FR-30).
- No specific lab/lecture section pairing data — any lab pairs with any lecture of the same course (FR-31).
- No shortlist or feedback-marking step — courses go directly to the Plan or alternatives via FR-25's two actions.
- No seat-availability freshness disclaimer in v1 (FR-12, deferred to future work).
- No mobile-responsive layout — **superseded:** a dedicated mobile layout exists (e.g. `CourseDetailsPanel.tsx`'s bottom-sheet mode on narrow screens, in place of the desktop side panel).
- No defensive handling for a non-student visitor (faculty, parent, prospective student) running the intake — the app assumes whoever completes it is a current student; no identity check exists given the no-auth design (NFR-3).
- No persistent, reachable-anytime help/FAQ panel or dedicated onboarding tutorial in v1 — the chat's inline explanations (e.g. UJ-1's walkthrough before recommendations) are the only onboarding mechanism. The privacy notice (Constraints — Privacy) remains the one exception, shown before intake.

## 6. MVP Scope

**In scope:** Features 1–9 as drafted in §4 — intake/profile, degree progress (including the Gettysburg Curriculum, minors, and graduation requirements), course/term lookup, prerequisite checking, scope-limited conversational advisor (including major-fit questions), course recommendations with direct Plan/alternative entry, the Plan itself (real-time conflict detection, schedule preview), PDF export, and the vector-database foundation covering all majors/minors from day one. **Out of scope:** everything listed in §5 Non-Goals (the explicit end-of-chat action from the original FR-38 remains unbuilt — see §4.8).

## 7. Success Metrics

**Primary**
- **SM-1**: 100% of the hand-built synthetic student profiles (e.g. "Mia: first-year, undeclared, interested in CS and Econ, no courses taken") complete the full flow — intake → recommendations → Plan → PDF export — producing the manually verified correct answer at each step, with nothing fabricated. Validates Features 1, 2, 4, 6, 7, 8.

**Counter-metrics (do not optimize)**
- **SM-C1**: One synthetic profile is held out — never examined during development — and tested only at the end. It must also complete the flow correctly. Counterbalances SM-1 by guarding against tuning the system only to the known development profiles rather than genuinely generalizing.

**Notes:**
- This PRD measures flow-correctness only — whether the system produces the right answer — not outcome/adoption metrics (whether students or advisors actually find the exported report useful, or whether using the tool changes behavior). That's an explicit scope choice for this MVP pass, not an oversight; a pilot stage would need outcome metrics of its own.
- Features 3 (Catalog Lookup) and 5 (Conversational Advisor) have no dedicated success metric — they're exercised as dependencies of SM-1's end-to-end flow rather than measured standalone.

## Cross-Cutting NFRs

- **NFR-1:** A processing/loading indicator appears within 1 second of sending a message or acting on a component.
- **NFR-2:** Replies stream as they're produced.
- **NFR-3:** Student data (profile, Plan, conversation) lives only in the browser's `sessionStorage` for that tab (`client/src/session/tabState.ts`) — it survives a page refresh but not closing the tab, and nothing is stored server-side beyond the active session. The PDF and a separate emailed intake-export (Feature 8 / `server/services/email.py`) are both explicit exceptions that leave the device by design, sent only at the student's own request.
- **NFR-4:** The model receives only the information the current question needs — the full profile isn't attached to every request by default.
- **NFR-5:** All traffic uses HTTPS; no API keys or credentials reach the client.
- **NFR-6:** The app does not crash on invalid input or an unavailable data source — it shows a plain-language message (FR-21) and preserves the session.
- **NFR-7:** v1 supports current desktop and mobile versions of Chrome, Firefox, Safari, and Edge — narrow screens get a dedicated layout (e.g. a bottom-sheet course-details panel) rather than a squeezed-down desktop view (§5).
- **NFR-8:** The interface feels like a modern AI chat application — continuous conversation, streamed replies (NFR-2), and animated transitions as components (progress panel, cards, calendar, dialogs) appear or update. Specific visual treatment is a UX/frontend concern (an existing frontend mockup — not yet pulled into this branch — may already define it); this NFR states the capability-level expectation only.
- **NFR-9:** The chat, course cards, progress panel, course-set/calendar view, and advising report share one consistent visual design. Like NFR-8, the specific design system/style guide is a UX/frontend artifact (potentially the existing, not-yet-pulled mockup) — this NFR states the capability-level expectation only, not a testable bound of its own.
- **NFR-10:** Every interactive control (Plan/alternative actions, export) is clearly labeled and identifiable as interactive.

**Notes:**
- **QA implication** of the vector-DB-based reasoning (FR-7): outputs aren't guaranteed identical run to run, since reasoning is retrieval-augmented (RAG) rather than deterministic rule evaluation. Testing strategy likely needs to shift toward evaluation-style spot-checks against an expected-answer set (per §7's synthetic profiles) rather than exact-match assertions.

## Constraints and Guardrails — Privacy

- A privacy notice is shown before intake begins: data is self-reported, used only for this session, and deleted when the session ends; only what's needed for the current question is sent to the model provider.
- No access to any official academic record — self-reported data only, not validated against an authoritative source.
- No opt-in save exists in v1 — session data lives only in the browser (`sessionStorage`) for that tab's lifetime; the exported PDF and the separate emailed intake-export (Feature 8 / `server/services/email.py`) are the two ways data leaves the browser, both only at the student's own request.

## 8. Open Questions & Assumptions — Status

No open questions or unresolved assumptions remain — every tension surfaced while drafting this PRD (mobile scope, double-counting policy, success metrics) was explicitly resolved rather than left pending or silently assumed. Seat-data freshness (FR-12) is a logged Non-Goal (§5), not an open question.

One **live execution risk** is tracked, not resolved: Feature 9's data-engineering lift (scraping/embedding all majors/minors by day one) has no stated fallback if coverage is incomplete — see the risk note under §4.9.
