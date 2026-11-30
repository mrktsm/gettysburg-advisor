import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { AlignLeft, Ban, Check, ChevronLeft, ChevronRight, Clock, GraduationCap, ListChecks, ListEnd, MessageCircle, Plus, Sparkles, X } from 'lucide-react';
import { courseListingId, type CourseCardData, type CourseRef } from '../types/course';
import type { PlanRemoval } from '../types';
import { cn } from '../lib/utils';
import { CoursePanelContext, useCoursePanel, type CoursePanelLayout, type CoursePanelState } from '../chat/coursePanel';
import { addCoursesToPlan, bestSection, conflictsFor, describeAddition, moveToSlot, outcomeOf, weekOf, type PlanOutcome } from '../chat/plan';
import { previewPlan } from '../chat/coursePreview';
import { isPlanPreview } from '../chat/preview';
import { usePlanner, type PlannerController } from '../chat/usePlanner';
import { GettysburgLogo } from './GettysburgLogo';
import { ActionTooltip } from './ActionTooltip';
import { PlanPanel } from './PlanPanel';
import { CourseInfo } from './CourseInfo';
import { CoursePopover } from './CoursePopover';
import { availability } from '../chat/seats';
import { getToken } from '../session/tokenStorage';
import { loadPlan, saveTabState, type RetentionStatus } from '../session/tabState';

/** Wide enough for the panel beside a full chat column. Narrower screens get a bottom sheet. */
const WIDE_QUERY = '(min-width: 1024px)';

/** Wide screens show details in a card next to where the course was clicked; `?panel=side` brings back the side panel, to compare. */
const WIDE_LAYOUT: 'side' | 'modal' = new URLSearchParams(window.location.search).get('panel') === 'side' ? 'side' : 'modal';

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

/** Courses the advisor was asked to put in the plan. `key` names the reply they came in, so each is applied once. */
export type PlanRequest = { key: string; courses: CourseCardData[] };

/** Courses the advisor was asked to take back out of the plan (FR-49) — same one-key-per-reply contract as above. */
export type PlanRemovalRequest = { key: string; courses: PlanRemoval[] };

type ProviderProps = {
  persistSession?: boolean;
  planner?: PlannerController;
  showDropAreas?: boolean;
  /** Attaches a course to the composer's next message, or clears it (null). */
  onAttach: (course: CourseRef | null) => void;
  /** Puts the cursor in the composer. */
  onFocusComposer: () => void;
  /** Changes when the student sends a message; details close so the answer is in view. */
  closeKey: unknown;
  /** Buttons for the plan's header, beside close (the PDF download). */
  planActions?: ReactNode;
  /** Courses the student asked the advisor to add to their plan, in the order asked. */
  planRequests?: PlanRequest[];
  /** Courses the student asked the advisor to take back out of their plan (FR-49), in the order asked. */
  planRemovalRequests?: PlanRemovalRequest[];
  /** True while a right-edge panel ("My Profile", "Gettysburg Curriculum",
   * "Major Progress", or "Minor Progress") is open — closes course details
   * and the plan the moment one opens, so at most one panel is ever up at
   * once. */
  rightPanelOpen?: boolean;
  /** Fires whenever course details or the plan opens, so the caller can
   * close whichever right-edge panel was open — the other half of the
   * single-panel-at-a-time rule above. */
  onPanelOpen?: () => void;
  /** The chat, given what's beside it (course details or the plan, which takes more room) and where. */
  children: (layout: CoursePanelLayout | null, kind: 'course' | 'plan' | null) => ReactNode;
};

/**
 * Course details open beside the chat rather than inside the list, so the list keeps
 * its size and the conversation stays usable. The plan is shared by every list in the chat.
 */

export function CoursePanelProvider({ planner: sharedPlanner, showDropAreas = false, onAttach, onFocusComposer, closeKey, planActions, planRequests = [], planRemovalRequests = [], persistSession = false, rightPanelOpen = false, onPanelOpen, children }: ProviderProps) {
  const [course, setCourse] = useState<CourseCardData | null>(null);
  const [list, setList] = useState<CourseCardData[]>([]);
  const [ownerToken, setOwnerToken] = useState(getToken);
  const [restored] = useState(() => persistSession ? loadPlan(ownerToken) : null);
  const [retentionStatus, setRetentionStatus] = useState<RetentionStatus>('saved');
  const localPlanner = usePlanner(restored?.entries ?? (isPlanPreview ? previewPlan : []), isPlanPreview, restored?.term ?? (isPlanPreview ? 'Fall 2026' : null));
  const planner = sharedPlanner ?? localPlanner;
  const { entries: plan, open: planOpen, term: planTerm } = planner.snapshot;
  const { setPlan, setPlanOpen, setPlanTerm } = planner;
  // Each change to the plan says so for a moment, since the plan itself may be out of view.
  const [notice, setNotice] = useState<{ key: number; text: string } | null>(null);
  const [planOutcomes, setPlanOutcomes] = useState<Record<string, PlanOutcome>>(restored?.outcomes ?? {});
  const wide = useMediaQuery(WIDE_QUERY);
  const layout: CoursePanelLayout = wide ? WIDE_LAYOUT : 'sheet';
  // The plan has room to be a panel whenever the screen is wide, even while details open as a modal.
  const planLayout: CoursePanelLayout = wide ? 'side' : 'sheet';
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // What was clicked to open details, which the card opens next to.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  // The card leaves an open plan where it is; the side panel and phone sheet take its place.
  const detailsTakePanel = course !== null && layout !== 'modal';

  // The plan as of the latest render, for the effect below to add to.
  const planRef = useRef(plan);
  planRef.current = plan;
  // A request is applied once, so a course the student then removes doesn't come back with the next render.
  const appliedRequests = useRef(new Set<string>(restored?.applied ?? []));
  useEffect(() => {
    const fresh = planRequests.filter((request) => !appliedRequests.current.has(request.key));
    if (fresh.length === 0) return;
    fresh.forEach((request) => appliedRequests.current.add(request.key));
    // Each request in turn, so a later one sees what an earlier one added.
    const outcomes: Record<string, PlanOutcome> = {};
    const texts: string[] = [];
    let current = planRef.current;
    let lastTerm: string | null = null;
    for (const request of fresh) {
      const result = addCoursesToPlan(current, request.courses);
      current = result.plan;
      outcomes[request.key] = outcomeOf(result);
      const text = describeAddition(result);
      if (text) texts.push(text);
      const last = result.added[result.added.length - 1];
      if (last) lastTerm = last.course.term;
    }
    if (current !== planRef.current) setPlan(current);
    if (lastTerm) setPlanTerm(lastTerm);
    setPlanOutcomes((existing) => ({ ...existing, ...outcomes }));
    if (texts.length > 0) setNotice({ key: Date.now(), text: texts.join(' ') });
  }, [planRequests, setPlan, setPlanTerm]);

  const retrySave = useCallback(() => {
    if (!persistSession) return;
    const currentToken = getToken();
    if (!ownerToken && currentToken) {
      setOwnerToken(currentToken);
      return;
    }
    if (ownerToken === currentToken) {
      // Use committed outcomes, not request IDs that were just marked inside an effect.
      const applied = [...new Set([...(restored?.applied ?? []), ...Object.keys(planOutcomes)])];
      setRetentionStatus(saveTabState('plan', ownerToken, { entries: plan, term: planTerm, applied, outcomes: planOutcomes }));
    }
  }, [persistSession, ownerToken, plan, planTerm, planOutcomes, restored]);
  useEffect(() => { retrySave(); }, [retrySave]);
  // Same one-request-applied-once contract as the add effect above, via its own ref — removal
  // never needs an "outcome" the way adding does (no already-there/overlap cases to track), so
  // it only touches `plan` and the notice.
  const appliedRemovals = useRef(new Set<string>());
  useEffect(() => {
    const fresh = planRemovalRequests.filter((request) => !appliedRemovals.current.has(request.key));
    if (fresh.length === 0) return;
    fresh.forEach((request) => appliedRemovals.current.add(request.key));
    const ids = new Set(fresh.flatMap((request) => request.courses.map((course) => course.id)));
    const codes = fresh.flatMap((request) => request.courses.map((course) => course.code));
    setPlan((current) => current.filter((entry) => !ids.has(entry.course.id) && !ids.has(courseListingId(entry.course))));
    if (codes.length > 0) setNotice({ key: Date.now(), text: `${codes.join(', ')} removed from your plan.` });
  }, [planRemovalRequests, setPlan]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // The other half of the single-panel-at-a-time rule: a right-edge panel
  // opening closes course details and the plan, same as opening either of
  // those closes whichever right-edge panel was open (via `onPanelOpen`
  // below).
  useEffect(() => {
    if (!rightPanelOpen) return;
    setCourse(null);
    setPlanOpen(false);
  }, [rightPanelOpen, setPlanOpen]);

  const closeKeyRef = useRef(closeKey);
  useEffect(() => {
    // Only a new message closes things, not the first render.
    if (closeKeyRef.current === closeKey) return;
    closeKeyRef.current = closeKey;
    if (layout !== 'side') setCourse(null);
    // Keep the plan visible while discussing it; it shares state with the active AI request.
    // Only a new message should close details, not a change of layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeKey]);

  const state: CoursePanelState = {
    retentionStatus,
    retrySave,
    openId: course?.id ?? null,
    plan,
    planOpen,
    planTerm,
    planOutcomes,
    showPlanTerm: setPlanTerm,
    open: (next, nextList, nextAnchor) => {
      if (document.activeElement instanceof HTMLElement) returnFocusRef.current = document.activeElement;
      setList(nextList);
      setAnchor(nextAnchor ?? null);
      if (layout !== 'modal') setPlanOpen(false);
      setCourse((current) => (current?.id === next.id ? null : next));
      onPanelOpen?.();
    },
    close: () => setCourse(null),
    setCourseSlot: (item, slot) => {
      const existing = plan.find((entry) => entry.course.id === item.id);
      if (existing?.slot === slot) {
        setPlan((current) => current.filter((entry) => entry.course.id !== item.id));
        setNotice({ key: Date.now(), text: `${item.code} removed from your plan.` });
        return;
      }
      if (existing) {
        setPlan((current) => moveToSlot(current, item.id, slot));
        setNotice({ key: Date.now(), text: slot === 'alternative' ? `${item.code} moved to your alternatives.` : `${item.code} moved to your plan.` });
        return;
      }
      // Only the week has times that matter: a section is picked to fit it, and only it can clash.
      const week = weekOf(plan, item.term);
      const entry = { course: item, section: bestSection(item, week), slot };
      const clash = slot === 'week' ? conflictsFor(entry, week)[0] : undefined;
      setPlan((current) => [...current, entry]);
      setPlanTerm(item.term);
      setNotice({
        key: Date.now(),
        text: slot === 'alternative'
          ? `${item.code} added as an alternative.`
          : clash ? `${item.code} added. It overlaps ${clash.with.course.code}.` : `${item.code} added to your plan.`,
      });
    },
    togglePlan: () => {
      if (!planOpen && document.activeElement instanceof HTMLElement) returnFocusRef.current = document.activeElement;
      if (!planOpen) onPanelOpen?.();
      setCourse(null);
      setPlanOpen((current) => !current);
    },
    removeFromPlan: (courseId) => setPlan((current) => current.filter((entry) => entry.course.id !== courseId)),
    chooseSection: (courseId, section) => setPlan((current) => current.map((entry) => (entry.course.id === courseId ? { ...entry, section } : entry))),
    moveInPlan: (courseId, slot) => setPlan((current) => moveToSlot(current, courseId, slot)),
  };

  const close = () => {
    setCourse(null);
    returnFocusRef.current?.focus();
  };

  return (
    <CoursePanelContext.Provider value={state}>
      {children(detailsTakePanel ? layout : planOpen ? planLayout : null, detailsTakePanel ? 'course' : planOpen ? 'plan' : null)}
      <AnimatePresence>
        {planOpen && !detailsTakePanel && (
          <PlanPanel
            key={`plan-${planLayout}`}
            layout={planLayout}
            showDropAreas={showDropAreas}
            focusCourseId={planner.focusId}
            focusRevision={planner.snapshot.revision}
            actions={planActions}
            onClose={() => {
              setPlanOpen(false);
              returnFocusRef.current?.focus();
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {course && layout === 'modal' && (
          <CourseDetailsCard
            key={course.id}
            course={course}
            anchor={anchor}
            onClose={close}
            onAskAbout={() => {
              onAttach({ code: course.code, title: course.title, term: course.term });
              setCourse(null);
              onFocusComposer();
            }}
          />
        )}
        {course && layout !== 'modal' && (
          <CourseDetails
            key={layout}
            course={course}
            position={{ index: list.findIndex((item) => item.id === course.id), count: list.length }}
            onStep={(offset) => {
              const next = list[list.findIndex((item) => item.id === course.id) + offset];
              if (next) setCourse(next);
            }}
            layout={layout}
            onClose={close}
            onAskAbout={() => {
              onAttach({ code: course.code, title: course.title, term: course.term });
              // The modal and sheet cover the composer, so step aside; the chip stays.
              if (layout !== 'side') setCourse(null);
              onFocusComposer();
            }}
          />
        )}
      </AnimatePresence>
      {/* Over the chat, just above the composer; beside the side panel it centers on the chat. */}
      <div
        role="status"
        className="course-plan-notice"
        style={{ right: detailsTakePanel && layout === 'side' ? 'var(--course-panel-width)' : !detailsTakePanel && planOpen && planLayout === 'side' ? 'var(--plan-panel-width)' : 0 }}
      >
        <AnimatePresence>
          {notice && (
            <motion.p
              key={notice.key}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.2, ease: EASE }}
            >
              {notice.text}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </CoursePanelContext.Provider>
  );
}

type DetailsProps = {
  course: CourseCardData;
  /** Where this course sits in the list it was opened from. */
  position: { index: number; count: number };
  onStep: (offset: -1 | 1) => void;
  layout: CoursePanelLayout;
  onClose: () => void;
  onAskAbout: () => void;
};

/** Asking the advisor about a course: a quiet icon beside the close button, out of the plan actions' way. */
function AskAboutButton({ onAskAbout }: { onAskAbout: () => void }) {
  return (
    <ActionTooltip label="Ask about this course" aria-label="Ask about this course" onClick={onAskAbout} className="course-panel-close">
      <MessageCircle aria-hidden="true" />
    </ActionTooltip>
  );
}

function CourseDetailsActions({ course }: { course: CourseCardData }) {
  const { plan, setCourseSlot } = useCoursePanel();
  const slot = plan.find((entry) => entry.course.id === course.id)?.slot;
  const inPlan = slot === 'week';
  const isAlternative = slot === 'alternative';

  return (
    <>
      <button
        type="button"
        aria-pressed={inPlan}
        title={inPlan ? 'Remove from plan' : isAlternative ? 'Move to plan' : undefined}
        onClick={() => setCourseSlot(course, 'week')}
        className="course-panel-action course-panel-primary"
      >
        {inPlan ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
        {inPlan ? 'In your plan' : isAlternative ? 'Move to plan' : 'Add to plan'}
      </button>
      <button
        type="button"
        aria-pressed={isAlternative}
        title={isAlternative ? 'Remove from alternatives' : inPlan ? 'Move to alternatives' : undefined}
        onClick={() => setCourseSlot(course, 'alternative')}
        className="course-panel-action course-panel-secondary"
      >
        {isAlternative ? <ListChecks aria-hidden="true" /> : <ListEnd aria-hidden="true" />}
        {isAlternative ? 'Alternative' : inPlan ? 'Move to alternatives' : 'Add as alternative'}
      </button>
    </>
  );
}

const EASE = [0.22, 1, 0.36, 1] as const;

function CourseDetails({ course, position, onStep, layout, onClose, onAskAbout }: DetailsProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // The sheet drags down to close from its header only, so the body can still scroll.
  const dragControls = useDragControls();
  const side = layout === 'side';
  const sheet = layout === 'sheet';

  const hasPrevious = position.index > 0;
  const hasNext = position.index >= 0 && position.index < position.count - 1;

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  // Opening another course swaps the content in place; start it from the top, and beside the
  // chat, bring its row into view.
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    if (side) document.querySelector('.course-row-name[aria-expanded="true"]')?.closest('.course-row')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [course.id, side]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Caught on the way down, so an open plan underneath doesn't close with it.
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      // Arrow keys step through the list, except while typing.
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]');
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowLeft' && hasPrevious) onStep(-1);
      if (event.key === 'ArrowRight' && hasNext) onStep(1);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, onStep, hasPrevious, hasNext]);

  const content = (
    <>
      <header className="course-panel-head" onPointerDown={sheet ? (event) => dragControls.start(event) : undefined}>
        {sheet && <span aria-hidden="true" className="course-panel-grabber" />}
        <GettysburgLogo />
        <div className="min-w-0 flex-1">
          <h2 id={`course-panel-${course.id}`} className="course-panel-title">{course.title}</h2>
          <p className="course-panel-sub">
            <span>{course.code}</span>
            <span>{course.term}</span>
            <span>{course.credits} {course.credits === 1 ? 'credit' : 'credits'}</span>
          </p>
        </div>
        <div className="course-panel-tools">
          {position.count > 1 && (
            <>
              <button type="button" aria-label="Previous course" disabled={!hasPrevious} onClick={() => onStep(-1)} className="course-panel-close">
                <ChevronLeft aria-hidden="true" />
              </button>
              <span className="course-panel-count" aria-live="polite">{position.index + 1} of {position.count}</span>
              <button type="button" aria-label="Next course" disabled={!hasNext} onClick={() => onStep(1)} className="course-panel-close">
                <ChevronRight aria-hidden="true" />
              </button>
            </>
          )}
          <AskAboutButton onAskAbout={onAskAbout} />
          <button ref={closeRef} type="button" aria-label="Close course details" onClick={onClose} className="course-panel-close">
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      <div ref={bodyRef} className="course-panel-body soft-scroll scroll-fade">
        <CourseInfo course={course} />
      </div>

      <footer className="course-panel-actions">
        <CourseDetailsActions course={course} />
      </footer>
    </>
  );

  if (side) {
    // Beside the chat, not over it: the conversation stays usable, so this isn't modal.
    return (
      <motion.aside
        role="dialog"
        aria-modal="false"
        aria-labelledby={`course-panel-${course.id}`}
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ duration: 0.3, ease: EASE }}
        className="course-panel course-panel-side"
      >
        {content}
      </motion.aside>
    );
  }

  const scrim = (
    <motion.div
      aria-hidden="true"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
      className="course-panel-scrim"
    />
  );

  if (layout === 'modal') {
    // Over the chat, but the composer stays above the dim so the student can ask while reading.
    return (
      <>
        {scrim}
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-labelledby={`course-panel-${course.id}`}
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.2, ease: EASE }}
          className="course-panel course-panel-modal"
        >
          {content}
        </motion.div>
      </>
    );
  }

  return (
    <>
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="course-panel-scrim"
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`course-panel-${course.id}`}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ duration: 0.32, ease: EASE }}
        drag="y"
        dragListener={false}
        dragControls={dragControls}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 120 || info.velocity.y > 600) onClose();
        }}
        className="course-panel course-panel-sheet"
      >
        {content}
      </motion.div>
    </>
  );
}

/** Room kept clear at the bottom for the composer, which the card shouldn't cover. */
const COMPOSER_ROOM = 140;

type CardProps = {
  course: CourseCardData;
  anchor: HTMLElement | null;
  onClose: () => void;
  onAskAbout: () => void;
};

/**
 * Course details in a card centered over the chat, like the plan's course cards: description, why
 * it's here, prerequisites, what it counts toward, and every section, with adding it to the plan
 * and asking about it at the bottom.
 */
function CourseDetailsCard({ course, anchor, onClose, onAskAbout }: CardProps) {
  return (
    <CoursePopover anchor={anchor} clearBottom={COMPOSER_ROOM} labelledBy={`course-pop-${course.id}`} onClose={onClose}>
      <div className="plan-pop-tools">
        <AskAboutButton onAskAbout={onAskAbout} />
        <button type="button" title="Close" aria-label="Close course details" onClick={onClose} className="course-panel-close">
          <X aria-hidden="true" />
        </button>
      </div>

      <div className="plan-pop-head">
        <GettysburgLogo />
        <div className="min-w-0">
          <h3 id={`course-pop-${course.id}`} className="plan-pop-title">{course.title}</h3>
          <p className="plan-pop-sub">
            {course.code} · {course.term} · {course.credits} {course.credits === 1 ? 'credit' : 'credits'}
          </p>
        </div>
      </div>

      <ul className="plan-pop-rows">
        {course.description && <li><AlignLeft aria-hidden="true" /><div>{course.description}</div></li>}
        {course.reason && (
          <li>
            <Sparkles aria-hidden="true" />
            <div>
              <span className="plan-pop-muted">Why it’s here</span>
              {course.tag && <span className={cn('course-tag', `course-tag-${course.tag.replace(' ', '').toLowerCase()}`)}>{course.tag}</span>} {course.reason}
            </div>
          </li>
        )}
        <li><ListChecks aria-hidden="true" /><div><span className="plan-pop-muted">Prerequisites</span>{course.prerequisites}</div></li>
        {course.restrictions && <li><Ban aria-hidden="true" /><div><span className="plan-pop-muted">Restrictions</span>{course.restrictions}</div></li>}
        {course.curriculum && course.curriculum.length > 0 && (
          <li><GraduationCap aria-hidden="true" /><div><span className="plan-pop-muted">Counts toward</span>{course.curriculum.join(', ')}</div></li>
        )}
        {course.sections.length > 0 ? course.sections.map((section) => {
          const status = availability(section);
          return (
            <li key={section.name}>
              <Clock aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="plan-pop-section">
                  <span>{section.schedule.split('; ').map((part) => <span key={part} className="block">{part}</span>)}</span>
                  <span className={`course-seats-${status.tone}`}>{status.label}</span>
                </p>
                <span className="plan-pop-muted">Section {section.name} · {section.instructor} · {section.location}</span>
                {section.notes && <span className="plan-pop-note">{section.notes}</span>}
              </div>
            </li>
          );
        }) : <li><Clock aria-hidden="true" /><div>Sections are not listed yet.</div></li>}
      </ul>

      <div className="plan-pop-actions">
        <CourseDetailsActions course={course} />
      </div>
    </CoursePopover>
  );
}
