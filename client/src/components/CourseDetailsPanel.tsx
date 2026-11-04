import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { Check, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import type { CourseCardData, CourseRef } from '../types/course';
import { cn } from '../lib/utils';
import { availability } from '../chat/seats';
import { CoursePanelContext, type CoursePanelLayout, type CoursePanelState } from '../chat/coursePanel';
import { bestSection, conflictsFor, moveToSlot, slotForNew, weekOf, type PlanEntry } from '../chat/plan';
import { previewPlan } from '../chat/coursePreview';
import { GettysburgLogo } from './GettysburgLogo';
import { PlanPanel } from './PlanPanel';

/** Wide enough for the panel beside a full chat column. Narrower screens get a bottom sheet. */
const WIDE_QUERY = '(min-width: 1024px)';

/** `?panel=modal` shows details in a centered window over the chat instead of a side panel, to compare the two. */
const WIDE_LAYOUT: 'side' | 'modal' = new URLSearchParams(window.location.search).get('panel') === 'modal' ? 'modal' : 'side';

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

type ProviderProps = {
  /** Attaches a course to the composer's next message, or clears it (null). */
  onAttach: (course: CourseRef | null) => void;
  /** Puts the cursor in the composer. */
  onFocusComposer: () => void;
  /** Changes when the student sends a message; details close so the answer is in view. */
  closeKey: unknown;
  /** The chat, given how open details are laid out (null when closed). */
  /** Where the open panel is, and whether it's course details or the plan (which takes more room). */
  children: (layout: CoursePanelLayout | null, kind: 'course' | 'plan' | null) => ReactNode;
};

/**
 * Course details open beside the chat rather than inside the list, so the list keeps
 * its size and the conversation stays usable. The plan is shared by every list in the chat.
 */
/** `?preview=plan` starts with a sample plan open, for working on its design. */
const isPlanPreview = new URLSearchParams(window.location.search).get('preview') === 'plan';

export function CoursePanelProvider({ onAttach, onFocusComposer, closeKey, children }: ProviderProps) {
  const [course, setCourse] = useState<CourseCardData | null>(null);
  const [list, setList] = useState<CourseCardData[]>([]);
  // A mock for now: the plan lives in memory and is gone on reload.
  const [plan, setPlan] = useState<PlanEntry[]>(isPlanPreview ? previewPlan : []);
  const [planOpen, setPlanOpen] = useState(isPlanPreview);
  // Each change to the plan says so for a moment, since the plan itself may be out of view.
  const [notice, setNotice] = useState<{ key: number; text: string } | null>(null);
  const wide = useMediaQuery(WIDE_QUERY);
  const layout: CoursePanelLayout = wide ? WIDE_LAYOUT : 'sheet';
  // The plan has room to be a panel whenever the screen is wide, even while details open as a modal.
  const planLayout: CoursePanelLayout = wide ? 'side' : 'sheet';
  const saved = plan.map((entry) => entry.course.id);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // "Ask about it" closes the sheet or modal on purpose, and the chip should outlive it.
  const keepAttachmentRef = useRef(false);

  // The open course rides along with whatever the student types next, as a chip they can remove.
  useEffect(() => {
    if (course) onAttach({ code: course.code, title: course.title, term: course.term });
    else if (!keepAttachmentRef.current) onAttach(null);
    keepAttachmentRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course?.id]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const closeKeyRef = useRef(closeKey);
  useEffect(() => {
    // Only a new message closes things, not the first render.
    if (closeKeyRef.current === closeKey) return;
    closeKeyRef.current = closeKey;
    if (layout !== 'side') setCourse(null);
    if (planLayout !== 'side') setPlanOpen(false);
    // Only a new message should close details, not a change of layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeKey]);

  const state: CoursePanelState = {
    openId: course?.id ?? null,
    saved,
    plan,
    planOpen,
    open: (next, nextList) => {
      if (document.activeElement instanceof HTMLElement) returnFocusRef.current = document.activeElement;
      setList(nextList);
      setPlanOpen(false);
      setCourse((current) => (current?.id === next.id ? null : next));
    },
    close: () => setCourse(null),
    toggleSave: (item) => {
      if (saved.includes(item.id)) {
        setPlan((current) => current.filter((entry) => entry.course.id !== item.id));
        setNotice({ key: Date.now(), text: `${item.code} removed from your plan.` });
        return;
      }
      // Only the week has times that matter: a section is picked to fit it, and only it can clash.
      const week = weekOf(plan, item.term);
      const slot = slotForNew(plan, item.term);
      const entry = { course: item, section: bestSection(item, week), slot };
      const clash = slot === 'week' ? conflictsFor(entry, week)[0] : undefined;
      setPlan((current) => [...current, entry]);
      setNotice({
        key: Date.now(),
        text: slot === 'alternative'
          ? `${item.code} added as an alternative. Your week is full.`
          : clash ? `${item.code} added. It overlaps ${clash.with.course.code}.` : `${item.code} added to your plan.`,
      });
    },
    togglePlan: () => {
      if (!planOpen && document.activeElement instanceof HTMLElement) returnFocusRef.current = document.activeElement;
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
      {children(course ? layout : planOpen ? planLayout : null, course ? 'course' : planOpen ? 'plan' : null)}
      <AnimatePresence>
        {planOpen && !course && (
          <PlanPanel
            key={`plan-${planLayout}`}
            layout={planLayout}
            onClose={() => {
              setPlanOpen(false);
              returnFocusRef.current?.focus();
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {course && (
          <CourseDetails
            key={layout}
            course={course}
            position={{ index: list.findIndex((item) => item.id === course.id), count: list.length }}
            onStep={(offset) => {
              const next = list[list.findIndex((item) => item.id === course.id) + offset];
              if (next) setCourse(next);
            }}
            layout={layout}
            saved={saved.includes(course.id)}
            onToggleSave={() => state.toggleSave(course)}
            onClose={close}
            onAskAbout={() => {
              onAttach({ code: course.code, title: course.title, term: course.term });
              // The modal and sheet cover the composer, so step aside and keep the chip.
              if (layout !== 'side') {
                keepAttachmentRef.current = true;
                setCourse(null);
              }
              onFocusComposer();
            }}
          />
        )}
      </AnimatePresence>
      {/* Over the chat, just above the composer; beside the side panel it centers on the chat. */}
      <div
        role="status"
        className="course-plan-notice"
        style={{ right: course && layout === 'side' ? 'var(--course-panel-width)' : !course && planOpen && planLayout === 'side' ? 'var(--plan-panel-width)' : 0 }}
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
  saved: boolean;
  onToggleSave: () => void;
  onClose: () => void;
  onAskAbout: () => void;
};

const EASE = [0.22, 1, 0.36, 1] as const;

function CourseDetails({ course, position, onStep, layout, saved, onToggleSave, onClose, onAskAbout }: DetailsProps) {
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
      if (event.key === 'Escape') onClose();
      // Arrow keys step through the list, except while typing.
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]');
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowLeft' && hasPrevious) onStep(-1);
      if (event.key === 'ArrowRight' && hasNext) onStep(1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
          <button ref={closeRef} type="button" aria-label="Close course details" onClick={onClose} className="course-panel-close">
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      <div ref={bodyRef} className="course-panel-body soft-scroll">
        <p className="course-panel-description">{course.description}</p>

        {/* Label and value rows split by hairlines, like the rows of the course list. */}
        <dl className="course-panel-rows">
          {course.reason && (
            <div>
              <dt>Why it’s here</dt>
              <dd>
                {course.tag && <span className={cn('course-tag', `course-tag-${course.tag.replace(' ', '').toLowerCase()}`)}>{course.tag}</span>}
                {course.reason}
              </dd>
            </div>
          )}
          <div><dt>Prerequisites</dt><dd>{course.prerequisites}</dd></div>
          {course.restrictions && <div><dt>Restrictions</dt><dd>{course.restrictions}</dd></div>}
          {course.curriculum && course.curriculum.length > 0 && (
            <div><dt>Counts toward</dt><dd>{course.curriculum.join(', ')}</dd></div>
          )}
        </dl>

        <h3 className="course-panel-label">{course.sections.length === 1 ? 'Section' : 'Sections'}</h3>
        {course.sections.length > 0 ? (
          <ul className="course-panel-sections">
            {course.sections.map((section) => {
              const status = availability(section);
              return (
                <li key={section.name}>
                  <p className="course-panel-section-top">
                    <span>{section.schedule.split('; ').map((part) => <span key={part} className="block">{part}</span>)}</span>
                    <span className={`course-seats-${status.tone}`}>{status.label}</span>
                  </p>
                  <p className="course-panel-muted">Section {section.name} · {section.instructor} · {section.location}</p>
                  {section.notes && <p className="course-panel-note">{section.notes}</p>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="course-panel-muted">Sections are not listed yet.</p>
        )}
      </div>

      <footer className="course-panel-actions">
        <button type="button" aria-pressed={saved} onClick={onToggleSave} className={cn('course-panel-primary', saved && 'course-panel-primary-on')}>
          {saved ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {saved ? 'In your plan' : 'Add to plan'}
        </button>
        <button type="button" onClick={onAskAbout} className="course-row-link">
          Ask about this course
        </button>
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
