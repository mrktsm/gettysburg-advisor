---
status: final
created: '2026-10-19'
updated: '2026-10-19'
sources: ['_bmad-output/planning-artifacts/prds/prd-cs440-2026-10-19/prd.md', 'codex/gettysburg-ui-redesign branch (client/src)']
name: 'CS440 Course Advisor'
description: 'A desktop-only advising chatbot for Gettysburg College first-years and sophomores — a 2-screen app (Welcome, Conversation) extracted verbatim from the existing codex/gettysburg-ui-redesign branch, extended with five new in-conversation components for intake, degree progress, course recommendations, course-set scheduling, and report export.'
colors:
  gburg-blue: '#043371'
  gburg-orange: '#CC4E00'
  gburg-sky: '#8fdbff'
  gburg-sand: '#f3ebe2'
  gburg-ink: '#222222'
  gburg-gray: '#747474'
  surface-base: '#FFFFFF'
  surface-welcome-start: '#F3F3F2'
  surface-welcome-end: '#F8F8F7'
  surface-control: '#F3F3F3'
  surface-control-hover: '#E9E9E9'
  surface-photo-placeholder: '#E9E9E7'
  text-placeholder: '#666666'
  border-hairline: 'rgba(0,0,0,0.03)'
  user-bubble-fill: 'rgba(4,51,113,0.05)'
  send-disabled-fill: 'rgba(4,51,113,0.10)'
  error-bg: '#FEF2F2'
  error-border: '#FECACA'
  error-text: '#991B1B'
  status-met-bg: '#DCFCE7'
  status-met-fg: '#166534'
  status-in-progress-bg: '#FFEDD5'
  status-in-progress-fg: '#9A3412'
  status-not-met-bg: '#F5F5F4'
  status-not-met-fg: '#57534E'
  card-taking-border: '{colors.gburg-orange}'
  card-taking-bg: 'rgba(204,78,0,0.05)'
  card-taking-fg: '#9A3412'
  schedule-accent-1: '{colors.gburg-blue}'
  schedule-accent-2: '{colors.gburg-orange}'
  schedule-accent-3: '{colors.gburg-sky}'
  schedule-accent-4: '{colors.gburg-sand}'
  schedule-accent-5: '#E8C7C2'
  pdf-ink: '#000000'
  pdf-paper: '#FFFFFF'
  pdf-rule: '#CCCCCC'
typography:
  heading-welcome:
    fontFamily: '"Libre Baskerville", Georgia, serif'
    fontSize: 'clamp(24px, 8.4vw, 40px); 64px at md; 72px at lg'
    fontWeight: '400'
    lineHeight: '1.15'
    letterSpacing: '-0.035em'
  advisor-reply:
    fontFamily: '"Libre Baskerville", Georgia, serif'
    fontSize: '18px; 20px at md'
    fontWeight: '400'
    lineHeight: '1.65'
  ui-body:
    fontFamily: '"DM Sans", "Helvetica Neue", Arial, sans-serif'
    fontSize: '17px; 20px at md'
    fontWeight: '400'
    lineHeight: '1.45'
    letterSpacing: '-0.01em'
  ui-label:
    fontFamily: '"DM Sans", "Helvetica Neue", Arial, sans-serif'
    fontSize: '13px–14px'
    fontWeight: '500'
    lineHeight: '1.4'
  ui-heading-in-reply:
    note: 'Markdown h1–h4 inside an advisor reply render in DM Sans semibold at 0.8em–0.84em of body size, NOT the serif face — a deliberate break so structural headings read as UI, not prose.'
  pdf-body:
    fontFamily: 'system default serif/sans (browser/print default — no custom font load)'
    fontSize: '11pt–12pt equivalent'
    fontWeight: '400'
    lineHeight: '1.4'
rounded:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 32px
  xl: 40px
  '2xl': 48px
  '3xl': 64px
  full: 9999px
spacing:
  '1': 4px
  '2': 8px
  '3': 12px
  '4': 16px
  '5': 20px
  '6': 24px
  '8': 32px
  '10': 40px
  '12': 48px
  '16': 64px
  '20': 80px
  content-max-width: 768px
components:
  welcome-composer:
    radius: '{rounded.lg} mobile / {rounded.2xl} desktop'
    border: '2px solid {colors.gburg-ink}'
    shadow: '0 10px 20px rgba(1,14,36,0.08)'
    fill: '{colors.surface-base}'
  docked-composer:
    radius: '{rounded.xl}'
    fill: '{colors.surface-base}'
    text: '{typography.ui-body}'
  intake-pill:
    radius: '{rounded.full}'
    unselected: 'white fill, 1–2px navy-tinted outline, {colors.gburg-blue} text'
    selected: '{colors.gburg-blue} fill, white text'
    disabled: 'white fill, {colors.gburg-gray} text/outline at reduced opacity (~40%), non-interactive'
    text: '{typography.ui-body}'
  catalog-search:
    radius: '{rounded.md}'
    panel-fill: '{colors.surface-base}'
    row-hover: '{colors.gburg-sand}'
    pill: '{colors.gburg-blue} fill, white text, {rounded.full} — the same added-chip used for courses, major/minor, and interested area(s)'
    text: '{typography.ui-body}'
  course-card:
    radius: '{rounded.lg}'
    fill: '{colors.surface-base}'
    shadow: 'soft single-layer, tuned lighter than the carousel (card sits in a scroll list, not hero)'
    title: '{typography.ui-body} (DM Sans, bold) — NOT serif; cards are structured data, not advisor prose'
    badges: 'two distinct families, never merged into one shape — requirement-tag for "what this satisfies" (FR-23), status-badge for prerequisite-eligibility verdict (FR-13 via Feature 4) — see each below'
    view-details-link: '{typography.ui-label}, {colors.gburg-blue} text, no underline at rest, underline on hover — same link treatment as markdown links in StreamedText'
  requirement-tag:
    radius: '{rounded.full}'
    style: 'outline pill, 1px {colors.gburg-blue} border at ~15% opacity tint fill, {colors.gburg-blue} text'
    copy-pattern: '"Fulfills: {requirement name}" for a specific major/minor/gen-ed line; plain "{term}" (for example, "Fall 2026") for the term tag, no "Fulfills:" prefix on that one'
    text: '{typography.ui-label}'
  feedback-marks:
    radius: '{rounded.full}'
    layout: 'single segmented pill, 3 joined segments, hairline divider between segments'
    unselected-segment: 'transparent fill, {colors.gburg-ink} text'
    selected-segment: '{colors.gburg-blue} fill, white text, bold'
    text: '{typography.ui-label}'
  status-badge:
    radius: '{rounded.full}'
    met: '{colors.status-met-bg} fill / {colors.status-met-fg} text'
    in-progress: '{colors.status-in-progress-bg} fill / {colors.status-in-progress-fg} text'
    not-met: '{colors.status-not-met-bg} fill / {colors.status-not-met-fg} text'
    text: '{typography.ui-label}'
  progress-panel:
    radius: '{rounded.md} (panel edge where it meets the content area)'
    fill: '{colors.surface-base}'
    section-divider: 'hairline, {colors.border-hairline} darkened to a visible gray'
    row-chevron: 'expand affordance, {colors.gburg-gray}'
    disclaimer-text: '{typography.ui-label}, {colors.gburg-gray}'
  schedule-block:
    radius: '{rounded.sm}'
    fill: 'one of {colors.schedule-accent-1..5} at a pastel tint, cycled per distinct course'
    text: '{typography.ui-label}, bold course code + title line, regular time/location line'
  quick-reply-action:
    radius: '{rounded.full}'
    style: 'outline pill, 1–2px {colors.gburg-blue} border, {colors.gburg-blue} text, white fill; fills solid on hover/press — same family as intake-pill, not a new shape'
    text: '{typography.ui-body}'
  candidate-nav-control:
    radius: '{rounded.full}'
    reuse: 'identical visual spec to the existing carousel prev/next/pause controls ({colors.surface-control} fill, {colors.surface-control-hover} hover, focus-visible outline in {colors.gburg-blue})'
  candidate-diff-caption:
    text: '{typography.ui-label}, {colors.gburg-orange} — ties the "this changed" signal to the brand accent color already used for in-progress/attention states, distinct from the neutral gray used for section dividers and disclaimers'
    placement: 'directly under the candidate header (label + term + course count + credits), above the calendar grid'
  pdf-report:
    radius: '0 (print medium, no rounding)'
    fill: '{colors.pdf-paper}'
    text: '{colors.pdf-ink}, {typography.pdf-body}'
    rule: '{colors.pdf-rule}'
---

## Brand & Style

The CS440 Course Advisor is not a new visual identity — it is the existing Gettysburg-branded web app already built on the `codex/gettysburg-ui-redesign` branch, extended to cover five components the PRD requires but the branch doesn't yet have UI for. The posture already established in code: a calm, editorial, slightly institutional warmth — Gettysburg's own navy-and-serif brand voice — wrapped around a modern streaming-chat interaction model. It reads as "a college office, not a startup": generous whitespace, a serif welcome heading quoting the school's own redesigned public site, and interface chrome that recedes (DM Sans, muted grays, no loud iconography) so the conversation and the student's information stay the visual foreground.

The five new components (intake board, progress panel, course cards, course-set/calendar, PDF export) must read as the same product, not a bolted-on dashboard. Concretely: reuse the existing pill vocabulary (intake, feedback marks, quick-reply actions), the existing bespoke large-radius language (never a generic Tailwind `rounded-md`), the existing navy/white selected-state convention, and the existing habit of custom-tuned shadows rather than a default Tailwind elevation scale. The one deliberate exception is the PDF report (see **Elevation & Depth** and **Components**), which drops the brand visual language entirely because it is a document, not a screen.

**Both spines (this file and `EXPERIENCE.md`) win on conflict with any mock, wireframe, or import in `imports/`.** Two explicit deviations from the imports, per the memlog: (1) `class-card-brainstorm.png`'s "Add to plan" button is dropped — the PRD's Non-Goal (§5, FR-25) specifies exactly three feedback marks, no fourth action. (2) `selection-impact-brainstorm.png`'s entire interactive conflict-resolution dialog (Switch to Section / Keep-drop-others / Cancel) is **not built** — it predates FR-31's automatic skip-and-report behavior and is kept in `imports/` only as a record of a rejected direction, never as a visual reference.

## Colors

- **`gburg-blue` (`#043371`)** is the brand's single chromatic anchor: selected-state fill on pills and feedback marks, primary button fill (send, finalize, export), the welcome-panel focus-visible outline color, and the student's own message-bubble tint (`user-bubble-fill`, a 5%-opacity wash — never a solid fill, so the student's words stay quiet against the white conversation background).
- **`gburg-orange` (`#CC4E00`)** is the hue family behind the progress panel's **in progress** status, but the actual text/background pair (`status-in-progress-fg`/`-bg`) is a darkened, WCAG-AA-verified variant (`#9A3412`/`#FFEDD5`), not the raw brand hex — orange at full saturation fails contrast at small text sizes. This is the only semantic use of the orange family in the system; it does not appear as a second "brand accent" color elsewhere.
- **`gburg-sky` (`#8fdbff`)** and **`gburg-sand` (`#f3ebe2`)** are secondary/tertiary brand tones. In the existing app they appear only indirectly (background gradients, photo washes); in this pass they're repurposed as two of the course-set calendar's distinct per-course block tints (`schedule-accent-3`, `schedule-accent-4`), since the calendar needs several visually distinct but still on-brand pastels and the existing palette only supplies two chromatic colors (blue, orange) plus two neutrals.
- **`gburg-ink` (`#222222`)** is body text and the welcome heading's text color — not true black, which the code deliberately avoids.
- **`gburg-gray` (`#747474`)** is secondary/meta text: section captions, the progress panel's estimate disclaimer, schedule-block meta lines.
- **Status colors are a new, small palette layered on top of the brand six**, each pair chosen from the standard accessible-text-on-tint convention (darkened foreground on a light tint, not the raw brand hue) and verified against WCAG AA (4.5:1 for normal text) rather than picked by eye: `status-met` (`#166534`/`#DCFCE7`, a deep green), `status-in-progress` (`#9A3412`/`#FFEDD5`, a darkened orange tying back to `gburg-orange`'s hue family), `status-not-met` (`#57534E`/`#F5F5F4`, a muted warm gray — explicitly **not** alarm-red, since the system is estimating, not failing the student). All three confirmed final and contrast-checked.
- **Error red** (`error-bg`/`error-border`/`error-text`) is the existing conversation-level network/retry error treatment (Tailwind's `red-50`/`red-200`/`red-800`) — intentionally outside the brand palette, since it's a system-failure state, not a content state, and predates this UX pass. Left as-is; not to be confused with `status-not-met`, which must stay muted.
- **PDF colors** (`pdf-ink`/`pdf-paper`/`pdf-rule`) are plain black-on-white with a light gray rule — no brand color at all. This is deliberate (see **Elevation & Depth**).


## Typography

Two families, used for a deliberate contrast the existing code comments call out explicitly — this is not "pick a serif and a sans," it's a specific split:

- **Libre Baskerville (serif)** is used in exactly two places: the welcome screen's "Ready for {term}?" heading (`heading-welcome`), and the advisor's own reply text in the conversation (`advisor-reply`). Nowhere else. It is the voice of *the advisor speaking*, not a general "elegant text" face.
- **DM Sans** is everything else: the student's own message bubble, the composer, status/activity text, markdown structural headings *inside* an advisor reply (deliberately broken out of the serif body copy so they read as UI scaffolding, not prose), tables, code, and — new in this pass — every piece of the intake board, progress panel, course cards, feedback marks, schedule blocks, and quick-reply actions. **None of the five new components use the serif face.** They are structured data and controls, not advisor prose, and must look it.

Sizing stays in the existing two-tier responsive pattern (a mobile size, a `md:` bump) rather than a dense type ramp — reflecting the app's existing minimal type system, not re-deriving one. New component text (badges, pill labels, schedule-block meta) uses `ui-label` (13–14px, DM Sans medium) — smaller and quieter than conversational body text, consistent with how the existing `ActivityLine` status text is already sized down from the reply itself.

## Layout & Spacing

The spacing scale (4/8/12/16/20/24/32/40/48/64/80px) is extracted directly from the Tailwind utilities already in use (`gap-2.5`, `p-3`/`p-[22px]`, `px-6`/`px-12`, `pb-44`/`pt-20`, `mt-5`, `pb-8`) rather than invented fresh. The conversation column caps at `content-max-width` (768px, Tailwind's `max-w-3xl`) regardless of viewport — this governs the new components too: course cards, the progress panel's content, and the course-set calendar should respect the same reading-width discipline rather than stretching edge-to-edge, so the whole conversation (text and components alike) shares one visual column.

The progress panel is the one new element that breaks the single-column rule by design — it is a **sliding right-side panel** (per FR-5/PRD UJ-1), not an inline conversation component, and is explicitly student-toggleable (FR-5a). Its density should follow `imports/progress-panel-peoplesoft-ref.png` directly: grouped sections (Graduation Requirements / Gettysburg Curriculum / major / minor), each a list of requirement rows with generous row height and a hairline divider between rows — dense in information, not dense in whitespace.

Desktop-only (NFR-7) — see `EXPERIENCE.md` §Foundation for the full scope statement; no mobile breakpoint rules apply to the five new components.

## Elevation & Depth

No default Tailwind shadow token (`shadow-md`, `shadow-lg`, etc.) appears anywhere in the existing code, and this pass continues that discipline: every shadow is a custom, per-component tuned value. The carousel's shadow is a four-layer stacked soft shadow tuned for a large hero photo; the welcome composer's is a single soft drop shadow tuned for a floating pill. New components should follow the same logic — a shadow value tuned to what the component actually is, not a scale value picked for convenience:

- **Course cards** in the recommendation list sit in a scrollable list, not as a hero element — a single, light, close shadow (barely-there separation from the page, not a "lifted card" treatment) is appropriate; do not reuse the carousel's heavy multi-layer shadow here.
- **The progress panel** is a sliding surface over the conversation — it should carry a directional shadow on its left edge (the edge facing the content it's covering), not an all-around card shadow.
- **The PDF report carries no shadow, no elevation, no color depth at all.** This is the one deliberate full departure from the brand's visual language (memlog decision #11): plain, utilitarian, black-on-white, because it is a document to print and hand to a human advisor, not a screen — it should look like a clean printed handout, not a branded screenshot.

## Shapes

The existing radius language is large and bespoke — never a small, generic Tailwind corner. The scale above (`xs` 4px / `sm` 8px / `md` 16px / `lg` 32px / `xl` 40px / `2xl` 48px / `3xl` 64px / `full`) is extracted directly from the arbitrary values already in the code: `rounded-[32px]`, `rounded-[40px]`, `rounded-[48px]`, and `rounded-[64px]` for the large bespoke radii, plus Tailwind's own `rounded`/`rounded-lg`/`rounded-2xl` for the smaller inline cases (code spans, code blocks, the error alert). `xs` maps to inline `code`'s default `rounded`; `3xl` maps to the `CampusPhotos` desktop frame's `rounded-[64px]`. The new components should draw from this same scale rather than introduce a new radius value:

- **Course cards** use `lg` (32px) — the same family as the message bubble, since both are "a block of content floating on white."
- **The progress panel's** edge against the content uses `md` (16px) — closer to the error-alert/dropdown scale, since it's a dense data surface, not a hero element.
- **Feedback marks and quick-reply actions** use `full` — they are pills, like every other control in the system (intake pills, carousel controls, send/stop buttons).
- **Schedule blocks** use `sm` (8px) — small, dense, grid-constrained elements; a large radius would visually fight the grid lines of the calendar.
- **The PDF report uses no radius at all** (0) — print documents don't have rounded corners.

## Components

- **`welcome-composer` / `docked-composer`** *(existing, unchanged)* — the shared `layoutId="chat-composer"` pill that glides between the welcome screen and the docked conversation position. Hero variant: 2px ink-colored outline, soft shadow, large radius (`lg`/`2xl`). Docked variant: shorter — same border as the hero, no added outline accent — `xl` radius.
- See [`mockups/key-intake-board.html`](mockups/key-intake-board.html) for the full intake screen.
- **`intake-pill`** *(new, extends the existing pill pattern)* — single-select or multi-select toggle — nothing new visually: white/outline when unselected, `gburg-blue` fill + white text when selected — exactly the convention already established by the mockup import and consistent with how a selected carousel/composer state is rendered elsewhere. Class year keeps all four options (First-year/Sophomore/Junior/Senior) visible per the confirmed layout decision, with Junior/Senior rendered in the **disabled** pill state (muted outline/text, non-interactive, no hover or focus affordance) — this is a future-proofing layout choice, not a reopening of the v1 scope.
- **`catalog-search`** *(new)* — a persistent search box with a live, type-ahead suggestion list below it, and selections shown as removable pills above (the `added-chip`). **POST-FINAL AMENDMENT:** this is now one shared component reused as-is for all three catalog-backed intake fields — completed/current courses, major/minor, and interested area(s) — rather than three separate UI patterns; what differs between them is only the data source and selection cardinality, not the interaction. Focusing the box with no query browses the full option list (every entry not yet picked), not just filtered matches once the student starts typing. Major/minor is multi-select (a student can declare more than one major/minor) and closed-vocabulary (no free-typed value, per FR-2's catalog-only principle extended here) — "Undecided" is the default, no-selection state, shown as placeholder text rather than a pill, so there is nothing to remove until the student picks at least one; each pick adds its own removable pill, same as interested area(s) below. Interested area(s) is also multi-select and supports a free-typed department not in the list (FR-1's "Other" provision) via a dedicated "Add '{text}' as a custom interest" suggestion row (or pressing Enter), rather than a separate toggle control.
- See [`mockups/key-course-cards.html`](mockups/key-course-cards.html) for the recommendation list at full scale.
- **`course-card`** *(new)* — course code/section/credits line, bold title (DM Sans, not serif), short description, two distinct badge rows (`requirement-tag` for what it satisfies, `status-badge` for prerequisite eligibility — never merged into one pill shape), section meta (time/location/instructor/seats), a **View details** link, and the `feedback-marks` control. No "Add to plan" button (dropped per the deviation noted in Brand & Style). `lg` radius, light single-layer shadow. A card's visual treatment and position in the list do not change when it's marked — see the **`rank-row`** entry for the "definitely taking" accent, which applies only once ranking begins.
- **`requirement-tag`** *(new)* — the "Fulfills: {requirement}" / term pill on a course card, distinct from `status-badge`: an outline pill in a light `gburg-blue` tint, never the filled/solid treatment `status-badge` uses, so the two badge families stay visually distinguishable at a glance, not just by their text content.
- **`feedback-marks`** *(new)* — exactly three segments in one joined pill: *not interested* / *interested* / *definitely taking*. Selected segment fills `gburg-blue` with white bold text; unselected segments are transparent with ink text. Never rendered as three separate buttons — one control, one visual unit (see Brand & Style deviation 1).
- **`rank-row`** *(new)* — one reorderable row per shortlisted course (marked "interested" or "definitely taking") in the shortlist-ranking step: a drag handle, position number, course code + title, and up/down buttons (reordering is drag-and-drop *or* the buttons, since drag alone isn't keyboard-accessible). **POST-FINAL AMENDMENT:** a row for a course marked "definitely taking" gets `card-taking-border`/`card-taking-bg`/`card-taking-fg` (see **Colors**) — an orange-family border/wash plus an uppercase "★ Definitely taking" label before the course name, so the distinction isn't color-only — and these rows always start at the top of the initial ranked order, ahead of "interested" rows, since a student's firm choices are the most important thing to see and keep track of first. The student can still drag or button-reorder a "definitely taking" row anywhere afterward; the top placement is only the starting order.
- **`status-badge`** *(new)* — the requirement/eligibility pill on both course cards and progress-panel rows. Three states only: met / in progress / not met (see **Colors**). The PeopleSoft reference's fourth state (WAIVED) is folded visually into **met** — rendered identically, no visual distinction — since the system has no data source to distinguish a registrar waiver from a normally-satisfied requirement.
- See [`mockups/key-progress-panel.html`](mockups/key-progress-panel.html), including the undecided-major and unrecognized-major alternate states.
- **`progress-panel`** *(new)* — sliding right-side surface, `imports/progress-panel-peoplesoft-ref.png` density (grouped sections, chevron-affordance rows), Gettysburg color redesign (see **Colors**/**Shapes**). Disclaimer text styled `ui-label`/`gburg-gray`, positioned at the top of the panel, not buried per-row — behavior and content live in `EXPERIENCE.md`'s Progress panel row.
- See [`mockups/key-course-set-calendar.html`](mockups/key-course-set-calendar.html) for a full candidate view with the diff caption.
- **`schedule-block`** *(new)* — one calendar-grid cell per course meeting, following `schedule-calendar-brainstorm.png`'s structure directly: course code + title bold line, time + location meta line, color-coded fill cycling through the `schedule-accent-*` tokens per distinct course (not per section) so a course's MWF pattern reads as one visual unit across the week.
- See [`mockups/key-export-endchat.html`](mockups/key-export-endchat.html) for the finalize/export/end-chat moment in context.
- **`quick-reply-action`** *(new)* — inline action button under an advisor message (for example, the "end chat" action, FR-38). Outline pill in the `gburg-blue` family, same visual language as `intake-pill`'s unselected/selected states, never a plain-text reply option. Left-aligned under the advisor's message, distinct from the student's own right-aligned message bubble.
- **`candidate-nav-control`** *(new, reuses `CampusPhotos`/carousel controls verbatim)* — the "< Option 1 of 3 >" prev/next control for comparing the three course-set candidates. Same 56px circular control, same `surface-control`/`surface-control-hover` fill, same focus-visible outline treatment already established by the welcome-screen carousel buttons — this is a direct precedent reuse, not a new control family.
- **`pdf-report`** *(new)* — plain black-on-white, system print typography, light gray rule dividers, no brand color, no radius, no shadow. Carries the generation date, term, and the FR-36 planning-only/self-reported disclaimer as the first block on the page.

## Do's and Don'ts

| Do | Don't |
|---|---|
| Use Libre Baskerville only for the welcome heading and advisor reply prose | Use the serif face for any of the five new components (cards, panel, badges, schedule, PDF) |
| Keep every new control inside the existing pill/large-radius/custom-shadow vocabulary | Introduce a small generic Tailwind radius (`rounded-md`, `rounded-sm`) or a default shadow token anywhere in the five new components |
| Render WAIVED requirements identically to a normally-met requirement | Invent a fourth visual status, or show WAIVED with its own color |
| Keep `status-not-met` muted (warm gray) | Reuse the conversation-level error red for `status-not-met` — that red is reserved for system failures, not content states |
| Render the PDF report plain, black-on-white, unbranded | Carry the app's navy/serif/orange visual language into the exported PDF |
| Treat feedback marks as one joined three-segment control | Add a fourth action (for example, "Add to plan") next to or inside the feedback-marks control |
| Reuse the existing carousel control visual spec verbatim for candidate navigation | Design a new prev/next control style for the course-set candidates |
