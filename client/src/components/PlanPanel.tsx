import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { CalendarDays, ChevronDown, X } from 'lucide-react';
import { useCoursePanel, type CoursePanelLayout } from '../chat/coursePanel';
import { conflictsFor, dayNames, freeSection, meetingsOf, PLAN_COLORS, sectionOf, weekBlocks, type Block, type PlanEntry } from '../chat/plan';
import { shortSchedule, weekdays } from '../chat/schedule';
import { availability } from '../chat/seats';
import { cn } from '../lib/utils';
import { GettysburgLogo } from './GettysburgLogo';

/** The course panel's easing, so the plan slides in the same way. */
const EASE = [0.22, 1, 0.36, 1] as const;

/** The plan's way in: top right of the chat, once there's something in it. */
export function PlanButton() {
  const { plan, planOpen, togglePlan } = useCoursePanel();
  const count = plan.length;
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.button
          type="button"
          aria-expanded={planOpen}
          aria-haspopup="dialog"
          onClick={togglePlan}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.2, ease: EASE }}
          className={cn('plan-button', planOpen && 'plan-button-on')}
        >
          <CalendarDays aria-hidden="true" />
          Your plan
          {/* Keyed by the count so each add or remove gives it a small bump. */}
          <motion.span
            key={count}
            initial={{ scale: 1.35 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 18 }}
            className="plan-button-count"
          >
            {count}
          </motion.span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}

type PanelProps = {
  layout: CoursePanelLayout;
  onClose: () => void;
};

/**
 * The student's plan in the course panel's place, laid out like course details: the same header,
 * then the week as the main thing to look at, any overlap as a labeled row, and the courses.
 */
export function PlanPanel({ layout, onClose }: PanelProps) {
  const { plan, removeFromPlan, chooseSection } = useCoursePanel();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dragControls = useDragControls();
  const sheet = layout === 'sheet';
  const [highlight, setHighlight] = useState<string | null>(null);

  // A plan can span terms; it shows one at a time, the newest added first.
  const terms = [...new Set(plan.map((entry) => entry.course.term))];
  const [chosenTerm, setChosenTerm] = useState<string | null>(null);
  const term = chosenTerm && terms.includes(chosenTerm) ? chosenTerm : terms[terms.length - 1];
  const entries = plan.filter((entry) => entry.course.term === term);
  // Colors follow plan order, so a course keeps its color as others come and go after it.
  const colorOf = (entry: PlanEntry) => PLAN_COLORS[plan.findIndex((item) => item.course.id === entry.course.id) % PLAN_COLORS.length];
  const credits = entries.reduce((sum, entry) => sum + entry.course.credits, 0);

  // Each overlapping pair once, in plan order.
  const overlaps = entries.flatMap((entry, index) => conflictsFor(entry, entries)
    .filter((conflict) => entries.indexOf(conflict.with) > index)
    .map((conflict) => ({ entry, ...conflict })));

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!highlight) return;
    document.getElementById(`plan-row-${highlight}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const timer = window.setTimeout(() => setHighlight(null), 1600);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  const content = (
    <>
      <header className="course-panel-head" onPointerDown={sheet ? (event) => dragControls.start(event) : undefined}>
        {sheet && <span aria-hidden="true" className="course-panel-grabber" />}
        <GettysburgLogo />
        <div className="min-w-0 flex-1">
          <h2 id="plan-panel-title" className="course-panel-title">Your plan</h2>
          <p className="course-panel-sub">
            {terms.length > 1 ? (
              <span className="plan-terms" role="group" aria-label="Term">
                {terms.map((item) => (
                  <button key={item} type="button" aria-pressed={item === term} onClick={() => setChosenTerm(item)}>{item}</button>
                ))}
              </span>
            ) : (
              <span>{term ?? 'No term yet'}</span>
            )}
            <span>{entries.length} {entries.length === 1 ? 'course' : 'courses'}</span>
            <span>{credits} {credits === 1 ? 'credit' : 'credits'}</span>
          </p>
        </div>
        <div className="course-panel-tools">
          <button ref={closeRef} type="button" aria-label="Close plan" onClick={onClose} className="course-panel-close">
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="course-panel-body soft-scroll">
        <WeekCalendar entries={entries} colorOf={colorOf} onPick={setHighlight} />

        {overlaps.length > 0 && (
          <dl className="course-panel-rows plan-overlaps">
            {overlaps.map((overlap) => {
              const fix = freeSection(overlap.entry, entries) ?? freeSection(overlap.with, entries);
              const fixing = fix && overlap.entry.course.sections.includes(fix) ? overlap.entry : overlap.with;
              return (
                <div key={`${overlap.entry.course.id}-${overlap.with.course.id}`}>
                  <dt>Overlap</dt>
                  <dd>
                    {overlap.entry.course.code} and {overlap.with.course.code} both meet {dayNames(overlap.days)} at the same time.
                    {fix && (
                      <button type="button" onClick={() => chooseSection(fixing.course.id, fix.name)} className="course-row-link plan-fix">
                        Move {fixing.course.code} to section {fix.name}, {shortSchedule(meetingsOf({ ...fixing, section: fix.name }))}
                      </button>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}

        <h3 className="course-panel-label plan-label">Courses</h3>
        {entries.length > 0 ? (
          <ul className="plan-rows">
            {entries.map((entry) => (
              <PlanRow
                key={entry.course.id}
                entry={entry}
                color={colorOf(entry)}
                overlapping={conflictsFor(entry, entries).length > 0}
                highlighted={highlight === entry.course.id}
                onSection={(section) => chooseSection(entry.course.id, section)}
                onRemove={() => removeFromPlan(entry.course.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="course-panel-muted">Nothing here yet. Add courses with the + beside any course the advisor suggests.</p>
        )}
      </div>

      <footer className="course-panel-actions">
        {/* Mock: will send the plan to the advisor once it can read it. */}
        <button type="button" disabled={entries.length === 0} className="course-panel-primary plan-ask">
          Ask about this plan
        </button>
        <p className="plan-fine">For planning only. It doesn’t register you.</p>
      </footer>
    </>
  );

  if (!sheet) {
    return (
      <motion.aside
        role="dialog"
        aria-modal="false"
        aria-labelledby="plan-panel-title"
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
        aria-labelledby="plan-panel-title"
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

/** Tall enough that a 50-minute class shows its code, title, and time. */
const HOUR_HEIGHT = 68;

function clock(minutes: number) {
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** Mon–Fri with hours down the side, straight on the panel. Overlapping classes share their slot side by side. */
function WeekCalendar({ entries, colorOf, onPick }: { entries: PlanEntry[]; colorOf: (entry: PlanEntry) => Block['color']; onPick: (courseId: string) => void }) {
  const days = weekBlocks(entries, colorOf);
  const all = days.flat();
  // A normal class day at least, stretched to fit early or late meetings.
  const first = Math.min(8, ...all.map((block) => Math.floor(block.start / 60)));
  const last = Math.max(17, ...all.map((block) => Math.ceil(block.end / 60)));
  const hours = Array.from({ length: last - first + 1 }, (_, index) => (first + index) * 60);
  const top = (minutes: number) => ((minutes - first * 60) / 60) * HOUR_HEIGHT;

  return (
    <figure className="plan-week" aria-label="Weekly schedule">
      <div className="plan-week-days" aria-hidden="true">
        <span />
        {weekdays.map((day) => <span key={day.key}>{day.key}</span>)}
      </div>
      <div className="plan-week-grid" aria-hidden="true" style={{ height: (hours.length - 1) * HOUR_HEIGHT }}>
        <div className="plan-week-times">
          {hours.map((minutes) => <span key={minutes} style={{ top: top(minutes) }}>{clock(minutes)}</span>)}
        </div>
        {days.map((blocks, day) => (
          <div key={day} className="plan-week-day">
            {hours.map((minutes) => <span key={minutes} className="plan-week-line" style={{ top: top(minutes) }} />)}
            {blocks.map((block) => {
              const height = top(block.end) - top(block.start);
              const section = sectionOf(block.entry);
              return (
                <motion.button
                  key={`${block.entry.course.id}-${block.start}`}
                  type="button"
                  tabIndex={-1}
                  onClick={() => onPick(block.entry.course.id)}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: EASE, delay: day * 0.04 }}
                  className={cn('plan-block', block.columns > 1 && 'plan-block-split', height >= 80 && 'plan-block-tall', height >= 120 && 'plan-block-long')}
                  // Position comes in as variables: side by side on wide screens, stacked on phones (see index.css).
                  style={{
                    ['--top' as string]: `${top(block.start)}px`,
                    ['--height' as string]: `${height}px`,
                    ['--column' as string]: block.column,
                    ['--columns' as string]: block.columns,
                    background: block.color.fill,
                    borderColor: block.color.border,
                    ['--plan-bar' as string]: block.color.bar,
                  }}
                >
                  <span className="plan-block-code">{block.entry.course.code}</span>
                  <span className="plan-block-title">{block.entry.course.title}</span>
                  <span className="plan-block-meta">{block.time}</span>
                  {section && <span className="plan-block-meta plan-block-room">{section.location}</span>}
                </motion.button>
              );
            })}
          </div>
        ))}
        {entries.length === 0 && <p className="plan-week-empty">Your week fills in as you add courses.</p>}
      </div>
      {/* The same week as a table, for screen readers. */}
      <table className="sr-only">
        <caption>Weekly schedule</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Classes</th></tr></thead>
        <tbody>
          {days.map((blocks, day) => (
            <tr key={day}>
              <th scope="row">{weekdays[day].key}</th>
              <td>{blocks.length > 0 ? blocks.map((block) => `${block.entry.course.code} ${block.entry.course.title}, ${block.time}${block.columns > 1 ? ', overlaps another class' : ''}`).join('; ') : 'No classes'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

type RowProps = {
  entry: PlanEntry;
  color: Block['color'];
  overlapping: boolean;
  highlighted: boolean;
  onSection: (section: string) => void;
  onRemove: () => void;
};

/** One course in the plan, like a section row in course details, with its calendar color beside it. */
function PlanRow({ entry, color, overlapping, highlighted, onSection, onRemove }: RowProps) {
  const { course } = entry;
  const section = sectionOf(entry);
  const meetings = meetingsOf(entry);
  const status = section && availability(section);

  return (
    <li id={`plan-row-${course.id}`} className={cn('plan-row', highlighted && 'plan-row-highlight')}>
      <span aria-hidden="true" className="plan-row-swatch" style={{ background: color.fill, borderColor: color.bar }} />
      <div className="min-w-0 flex-1">
        <p className="plan-row-title">{course.title}</p>
        <p className="course-panel-sub plan-row-sub">
          <span>{course.code}</span>
          {course.sections.length > 1 ? (
            <label className="plan-row-section">
              <span className="sr-only">Section of {course.code}</span>
              <select value={section?.name} onChange={(event) => onSection(event.target.value)}>
                {course.sections.map((item) => <option key={item.name} value={item.name}>Section {item.name}</option>)}
              </select>
              <ChevronDown aria-hidden="true" />
            </label>
          ) : section && <span>Section {section.name}</span>}
          {status && <span className={`course-seats-${status.tone}`}>{status.label}</span>}
        </p>
        <p className={cn('plan-row-when', overlapping && 'plan-row-when-overlap')}>
          {section ? (meetings.length > 0 ? shortSchedule(meetings) : 'Meeting time not listed') : 'Sections not yet listed'}
          {overlapping && <span> · Overlaps</span>}
        </p>
      </div>
      <button type="button" aria-label={`Remove ${course.code} from plan`} onClick={onRemove} className="course-panel-close plan-row-remove">
        <X aria-hidden="true" />
      </button>
    </li>
  );
}
