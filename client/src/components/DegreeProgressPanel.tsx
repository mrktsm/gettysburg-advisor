import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, X } from 'lucide-react';
import type { ProgramProgress, ProgressFetchResult, RequirementLine } from '../session/degreeProgress';

/** Matches `ProfilePanel`'s breakpoint exactly: side panel beside the chat
 * on wide screens, modal bottom sheet on narrow. */
const WIDE_QUERY = '(min-width: 1024px)';

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

const EASE = [0.22, 1, 0.36, 1] as const;

const STATUS_LABEL: Record<RequirementLine['status'], string> = {
  met: 'Met',
  in_progress: 'In progress',
  not_met: 'Not met',
};

const ALL_COURSES_LABEL: Record<'completed' | 'in_progress' | 'not_taken', string> = {
  completed: 'Completed',
  in_progress: 'In progress',
  not_taken: 'Not taken',
};

/** Q1 (spec-4-7, resolved): default to the first entry with `status:
 * "declared"` in the profile's own list order if any exist, else the
 * first entry overall -- mirrors the *old* priority-pick logic, but now
 * only picks which tab starts active, never which ones exist. */
function defaultActiveIndex(programs: ProgramProgress[]): number {
  const declaredIndex = programs.findIndex((program) => program.programStatus === 'declared');
  return declaredIndex !== -1 ? declaredIndex : 0;
}

type DegreeProgressPanelProps = {
  /** Used only for element keys/`aria` ids -- no longer drives the fetch
   * itself (`fetchProgress` does, see below). This story's second
   * instantiation passes `programId="major"`, a label, not a real backend
   * `program_id`, which is harmless here. */
  programId: string;
  title: string;
  /** Gates the fetch entirely: while `false`, the mount effect below does
   * nothing at all -- no network request, not merely "fetches but hides
   * the result." `Conversation.tsx` passes `enabled={!profileIncomplete}`
   * so a profile-less (preprompt-path) session never calls this route. */
  enabled: boolean;
  open: boolean;
  onClose: () => void;
  /** The one thing that varies between instantiations (spec-4-4,
   * generalizing the old internal `fetchDegreeProgress(programId)` call):
   * the curriculum panel passes `() => fetchDegreeProgress('curriculum')`,
   * the major panel passes `fetchMajorProgress` directly. */
  fetchProgress: () => Promise<ProgressFetchResult>;
  /** Shown for a `'not_applicable'` result (an empty `majors`/`minors`
   * list) -- the curriculum instantiation never produces this status, so
   * it can omit this prop; the major/minor instantiations each pass their
   * own noun so the message never says "major" while showing the Minor
   * Progress panel, or vice versa. */
  emptyMessage?: string;
  /** Fires exactly once, the first time this mount's fetch settles --
   * `true` only for a real `status: "ok"` response, `false` for every
   * other terminal state (`not_applicable`/`unavailable`/`failed`).
   * `App.tsx` auto-opens the panel only on `true`, and only the first time
   * this fires this session. */
  onFirstLoadResolved: (success: boolean) => void;
  /** Bumps (a new value, e.g. the profile's own `captured_at`) every time
   * the session's saved profile changes anywhere -- "My Profile", the
   * intake board, or the chat's own `update_profile` tool. Triggers fetch
   * #3 below, so a change made *while this panel is already open* (e.g.
   * the student tells the chat "I completed CS 111" with "Gettysburg
   * Curriculum" still open) shows up live instead of waiting for a
   * close/reopen. `null` (no profile yet) is never treated as a change in
   * itself. */
  profileVersion?: string | null;
};

/**
 * The "Gettysburg Curriculum" panel (spec-3-2): a shared, generic shell
 * mirroring `ProfilePanel.tsx`'s own (side panel on wide screens, modal
 * sheet on narrow; conversation and composer stay fully interactive
 * underneath). Fetches up to three times, for three different reasons:
 *   1. On mount, gated by `enabled`, independent of `open` -- since this
 *      fetch is what decides whether the panel auto-opens in the first
 *      place (AD-15), not a reaction to the student opening it. A remount
 *      (e.g. a trip back through the intake board) repeats this fetch; an
 *      accepted minor inefficiency, not something to cache around.
 *   2. Every time `open` transitions from `false` to `true` (a manual
 *      reopen), so a profile edit made elsewhere (e.g. autosaved via "My
 *      Profile") while this panel sat closed is never shown as stale data
 *      the next time the student opens it (spec-3-2 amendment -- a real
 *      bug found by hand-testing, not a design choice).
 *   3. Every time `profileVersion` changes while already `open` -- the
 *      same staleness problem as #2, but for a change that happens while
 *      the panel is sitting open rather than closed.
 */
export function DegreeProgressPanel({
  programId,
  title,
  enabled,
  open,
  onClose,
  fetchProgress,
  emptyMessage = "You haven't declared or indicated an intended selection yet.",
  onFirstLoadResolved,
  profileVersion = null,
}: DegreeProgressPanelProps) {
  const layout: 'side' | 'sheet' = useMediaQuery(WIDE_QUERY) ? 'side' : 'sheet';

  const [result, setResult] = useState<ProgressFetchResult | null>(null);
  // Which program's tab is showing -- only rendered as a visible tab strip
  // when `result.programs.length > 1` (spec-4-7), but always indexes into
  // `result.programs` for the content below, single-entry case included.
  const [activeIndex, setActiveIndex] = useState(0);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // Two independent aria-live regions (EXPERIENCE.md): one announces the
  // panel having opened, the other announces its content having loaded or
  // changed -- neither steals focus, unlike a role="alertdialog" would.
  const [openAnnouncement, setOpenAnnouncement] = useState('');
  const [contentAnnouncement, setContentAnnouncement] = useState('');

  const closeRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // Guards against calling `onFirstLoadResolved` more than once per mount
  // (belt-and-suspenders alongside the effect's own single run).
  const resolvedOnceRef = useRef(false);
  // Tracks `open`'s previous value so the reopen-fetch effect below can
  // tell a genuine closed->open transition apart from every other render.
  const wasOpenRef = useRef(open);
  // Callers typically pass `fetchProgress` as a fresh inline arrow function
  // every render (e.g. `() => fetchDegreeProgress('curriculum')`) -- a ref,
  // kept current every render, lets both fetch effects below depend only on
  // `enabled`/`open` and still always call the latest `fetchProgress`,
  // rather than re-fetching on every unrelated parent re-render.
  const fetchProgressRef = useRef(fetchProgress);
  fetchProgressRef.current = fetchProgress;
  // A request that never gets an answer (server down or restarting) shows the error, not a
  // "Loading…" that never ends.
  const loadProgress = (): Promise<ProgressFetchResult> =>
    fetchProgressRef.current().catch((): ProgressFetchResult => ({ status: 'failed' }));

  // Fetch #1: on mount, gated by `enabled` alone, independent of `open` --
  // this is what decides whether the panel auto-opens in the first place.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    loadProgress().then((next) => {
      if (cancelled) return;
      setResult(next);
      if (next.status === 'ok') setActiveIndex(defaultActiveIndex(next.programs));
      if (!resolvedOnceRef.current) {
        resolvedOnceRef.current = true;
        onFirstLoadResolved(next.status === 'ok');
      }
    });
    return () => {
      cancelled = true;
    };
    // Deliberately `enabled`-only: a fetch-on-mount, never re-run when
    // `open` toggles -- see the component doc comment above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Fetch #2: every closed->open transition, so reopening always shows
  // current data rather than whatever the mount-time fetch last saw (e.g.
  // a course added via "My Profile" while this panel sat closed). Still
  // gated by `enabled` -- a profile-less session's button is clickable,
  // but this must stay a no-op the same as the mount-time fetch does.
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!enabled || !open || wasOpen) return;
    let cancelled = false;
    loadProgress().then((next) => {
      if (cancelled) return;
      setResult(next);
      if (next.status === 'ok') setActiveIndex(defaultActiveIndex(next.programs));
    });
    return () => {
      cancelled = true;
    };
  }, [open, enabled]);

  // Tracks `profileVersion`'s previous value so fetch #3 below can tell a
  // genuine change apart from every other render (e.g. `open` toggling,
  // which has its own effect above) -- same pattern as `wasOpenRef`.
  const lastProfileVersionRef = useRef(profileVersion);

  // Fetch #3: a profile change arriving while this panel is already open
  // (e.g. the chat's own `update_profile` tool firing mid-conversation) --
  // refetches immediately instead of waiting for a close/reopen. A change
  // while closed is left to fetch #2 above once the student does reopen;
  // this effect only records it (via the ref) so that later transition
  // doesn't also think it's "new" a second time.
  useEffect(() => {
    if (lastProfileVersionRef.current === profileVersion) return;
    lastProfileVersionRef.current = profileVersion;
    if (!enabled || !open) return;
    let cancelled = false;
    loadProgress().then((next) => {
      if (cancelled) return;
      setResult(next);
      if (next.status === 'ok') setActiveIndex(defaultActiveIndex(next.programs));
    });
    return () => {
      cancelled = true;
    };
  }, [profileVersion, open, enabled]);

  useEffect(() => {
    if (open) {
      setOpenAnnouncement(`${title} panel opened.`);
      closeRef.current?.focus({ preventScroll: true });
    }
  }, [open, title]);

  useEffect(() => {
    if (result !== null) setContentAnnouncement(`${title} progress updated.`);
  }, [result, title]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      // Basic focus trap for the modal sheet only -- the side panel is
      // non-modal, so Tab is free to leave it, same as `ProfilePanel`.
      if (event.key !== 'Tab' || layout !== 'sheet') return;
      const container = sheetRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, layout]);

  const toggleExpanded = (lineId: string) => {
    setExpanded((current) => ({ ...current, [lineId]: !current[lineId] }));
  };

  const titleId = `degree-progress-panel-title-${programId}`;

  const content = (
    <>
      <header className="profile-panel-head">
        <h2 id={titleId} className="profile-panel-title">{title}</h2>
        <button ref={closeRef} type="button" aria-label={`Close ${title}`} onClick={onClose} className="profile-panel-close">
          <X aria-hidden="true" />
        </button>
      </header>

      <div className="profile-panel-body soft-scroll scroll-fade">
        {/* Not enabled (no profile yet) means nothing is ever fetched, so say why instead of
            showing a "Loading…" that never ends. */}
        {!enabled && (
          <p className="mt-2 font-ui text-[15px] text-gburg-gray">{emptyMessage}</p>
        )}
        {enabled && result === null && (
          <p className="font-ui text-[15px] text-gburg-gray">Loading your progress…</p>
        )}
        {enabled && result?.status === 'failed' && (
          <p role="alert" className="mt-2 font-ui text-[14px] text-red-700">
            Could not load your progress. Try reopening the panel.
          </p>
        )}
        {enabled && result?.status === 'not_applicable' && (
          <p className="mt-2 font-ui text-[15px] text-gburg-gray">{emptyMessage}</p>
        )}
        {enabled && result?.status === 'ok' && (() => {
          const programs = result.programs;
          const active = programs[activeIndex] ?? programs[0];
          return (
            <>
              {programs.length > 1 && (
                <div role="tablist" aria-label={`${title} selections`} className="mb-3 flex flex-wrap gap-1.5">
                  {programs.map((program, index) => {
                    const isActive = program === active;
                    return (
                      <button
                        key={`${program.program}-${index}`}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveIndex(index)}
                        className={
                          'flex items-center gap-1.5 rounded-full px-3 py-1.5 font-ui text-[13px] font-medium transition-colors ' +
                          (isActive
                            ? 'bg-gburg-ink text-white'
                            : 'bg-black/[0.04] text-gburg-gray hover:bg-black/[0.08]')
                        }
                      >
                        {program.title}
                        <span
                          className={
                            'rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase ' +
                            (isActive ? 'bg-white/20 text-white' : 'bg-black/10 text-gburg-gray')
                          }
                        >
                          {program.programStatus === 'declared' ? 'Declared' : 'Intended'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {!active.available && (
                <p className="mt-2 font-ui text-[15px] text-gburg-gray">
                  A checklist isn't available yet for {active.title}. Please check with your advisor.
                </p>
              )}

              {active.available && (
                <ul className="flex flex-col gap-2">
                  {active.lines.map((line) => {
                    const isExpanded = Boolean(expanded[line.requirement_line_id]);
                    return (
                      <li key={line.requirement_line_id} className="rounded-xl border border-black/5 bg-black/[0.02]">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpanded(line.requirement_line_id)}
                          className="flex w-full items-center gap-3 px-3 py-3 text-left"
                        >
                          <ChevronDown
                            aria-hidden="true"
                            className={`h-4 w-4 shrink-0 transition-transform ${isExpanded ? '' : '-rotate-90'}`}
                          />
                          <span className="flex-1 font-ui text-[15px] text-gburg-ink">{line.requirement_name}</span>
                          <span
                            className={
                              'shrink-0 rounded-full px-2 py-0.5 font-ui text-[12px] font-medium ' +
                              (line.status === 'met'
                                ? 'bg-green-100 text-green-800'
                                : line.status === 'in_progress'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-gburg-gray/15 text-gburg-gray')
                            }
                          >
                            {STATUS_LABEL[line.status]}
                          </span>
                        </button>
                        {isExpanded && line.all_courses && (
                          // Core: every one of this line's named courses is
                          // individually mandatory -- shows its own real
                          // status, uncapped by min_count (spec-4-7).
                          // `all_courses` (not `resolution_kind`) is the
                          // signal: the backend only populates it when
                          // min_count equals the line's full pool size
                          // (spec-4-9) -- a 'courses'-kind pick-N-of-M line
                          // (an elective bank, or an either/or alternative
                          // like "CS 201 or MATH 215") gets `null` here and
                          // falls through to the elective branch below.
                          <ul className="flex flex-col gap-1 px-3 pb-3 pl-10 font-ui text-[13px] text-gburg-gray">
                            {line.all_courses.length === 0 && (
                              <li>No courses listed.</li>
                            )}
                            {line.all_courses.map((course) => (
                              // `term` is always null here (Story 3.1's
                              // accepted v1 limitation) -- the course name
                              // alone, never a placeholder implying a term
                              // exists.
                              <li key={course.code} className="flex items-center justify-between gap-2">
                                <span>{course.code}</span>
                                <span
                                  className={
                                    'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ' +
                                    (course.status === 'completed'
                                      ? 'bg-green-100 text-green-800'
                                      : course.status === 'in_progress'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-gburg-gray/15 text-gburg-gray')
                                  }
                                >
                                  {ALL_COURSES_LABEL[course.status]}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {isExpanded && !line.all_courses && (
                          // Elective: a pool, potentially large (an
                          // attribute/subject/subject_range/same_subject
                          // match, or a 'courses'-kind pick-N-of-M list) --
                          // the full eligible pool is never materialized
                          // client-side here, so there's no "list every
                          // option" view the way core lines get.
                          // But the courses actually counted so far
                          // (`satisfying_courses`, already resolved by the
                          // backend) are a short, known list, so they're
                          // still named here, alongside the count bar, not
                          // instead of it.
                          <div className="flex flex-col gap-1.5 px-3 pb-3 pl-10 font-ui text-[13px] text-gburg-gray">
                            <div className="flex items-center justify-between gap-2">
                              <span>
                                {line.satisfying_courses.length} of {line.min_count} course
                                {line.min_count === 1 ? '' : 's'}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-gburg-gray/15">
                              <div
                                className={
                                  'h-full rounded-full ' +
                                  (line.status === 'met'
                                    ? 'bg-green-500'
                                    : line.status === 'in_progress'
                                      ? 'bg-amber-500'
                                      : 'bg-gburg-gray/40')
                                }
                                style={{
                                  width: `${Math.min(
                                    100,
                                    (line.satisfying_courses.length / Math.max(1, line.min_count)) * 100,
                                  )}%`,
                                }}
                              />
                            </div>
                            <ul className="flex flex-col gap-1">
                              {line.satisfying_courses.length === 0 && (
                                <li>No courses applied yet.</li>
                              )}
                              {line.satisfying_courses.map((code) => (
                                // `term` is always null here (Story 3.1's
                                // accepted v1 limitation) -- the course code
                                // alone, never a placeholder implying a term
                                // exists.
                                <li key={code}>{code}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          );
        })()}
      </div>
    </>
  );

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">{openAnnouncement}</p>
      <p role="status" aria-live="polite" className="sr-only">{contentAnnouncement}</p>
      <AnimatePresence>
        {open && layout === 'side' && (
          <motion.aside
            key={`degree-progress-panel-side-${programId}`}
            role="dialog"
            aria-modal="false"
            aria-labelledby={titleId}
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.22, ease: EASE }}
            className="profile-panel profile-panel-side"
          >
            {content}
          </motion.aside>
        )}
        {open && layout === 'sheet' && (
          <motion.div
            key={`degree-progress-panel-scrim-${programId}`}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="profile-panel-scrim"
          />
        )}
        {open && layout === 'sheet' && (
          <motion.div
            key={`degree-progress-panel-sheet-${programId}`}
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.32, ease: EASE }}
            className="profile-panel profile-panel-sheet"
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
