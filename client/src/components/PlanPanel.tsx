import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { AlignLeft, ArrowDownToLine, Check, ArrowUpToLine, CalendarDays, ChevronDown, Clock, ListChecks, MapPin, TriangleAlert, Trash2, UserRound, Users, X } from 'lucide-react';
import { useCoursePanel, type CoursePanelLayout } from '../chat/coursePanel';
import { byTermDate, conflictsFor, dayNames, freeSection, meetingsOf, PLAN_COLORS, sectionOf, WEEK_SIZE, weekBlocks, type Block, type PlanEntry, type Slot } from '../chat/plan';
import { shortSchedule, weekdays } from '../chat/schedule';
import { availability } from '../chat/seats';
import { cn } from '../lib/utils';
import { CoursePopover } from './CoursePopover';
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
  /** Buttons for the header, beside close (the summary). */
  actions?: React.ReactNode;
  onClose: () => void;
};

/** Below this width the courses go under the week instead of beside it. */
const SIDE_BY_SIDE = 640;

/**
 * The student's plan, with course details' header. Wider than course details, it keeps a column for
 * the courses beside the week. Opening a course, from its title or its block on the week, shows its
 * details in a card beside it, like a calendar event's. When narrow (phones, small laptops) the week
 * stays on top and the courses scroll under it.
 */
export function PlanPanel({ layout, actions, onClose }: PanelProps) {
  const { plan, planTerm, showPlanTerm, removeFromPlan, chooseSection, moveInPlan } = useCoursePanel();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dragControls = useDragControls();
  const sheet = layout === 'sheet';
  const [highlight, setHighlight] = useState<string | null>(null);
  // The course whose details card is open, and what opened it (the card sits beside it, and focus returns to it).
  const [popover, setPopover] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const body = usePaneSize(bodyRef);
  const stacked = body.width > 0 && body.width < SIDE_BY_SIDE;
  // Beside the courses the week fills the height. Above them it keeps a bit over half, and the list scrolls in the rest.
  const weekHeight = stacked ? Math.min(Math.round(body.height * 0.56), 440) : body.height - 24;

  // A plan can span terms, in date order; it shows one at a time: the one last added to or picked,
  // else the latest.
  const terms = [...new Set(plan.map((entry) => entry.course.term))].sort(byTermDate);
  const term = planTerm && terms.includes(planTerm) ? planTerm : terms[terms.length - 1];
  const entries = plan.filter((entry) => entry.course.term === term);
  // The week is what goes on the calendar and what overlaps are checked against; alternatives wait below it.
  const week = entries.filter((entry) => entry.slot === 'week');
  const alternatives = entries.filter((entry) => entry.slot === 'alternative');
  const weekFull = week.length >= WEEK_SIZE;
  // A color per place on the week, so the four never share one.
  const colorOf = (entry: PlanEntry) => PLAN_COLORS[Math.max(0, week.indexOf(entry)) % PLAN_COLORS.length];
  const credits = week.reduce((sum, entry) => sum + entry.course.credits, 0);
  // Closes by itself if the course leaves the plan or the term changes.
  const opened = popover ? entries.find((entry) => entry.course.id === popover.id) ?? null : null;
  const openCourse = (courseId: string, anchor: HTMLElement) =>
    setPopover((current) => (current?.id === courseId ? null : { id: courseId, anchor }));
  const closePopover = () => {
    popover?.anchor.focus({ preventScroll: true });
    setPopover(null);
  };

  // Each overlapping pair once, in plan order.
  const overlaps = week.flatMap((entry, index) => conflictsFor(entry, week)
    .filter((conflict) => week.indexOf(conflict.with) > index)
    .map((conflict) => ({ entry, ...conflict })));

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // An open course card catches Escape first (see CoursePopover), so this closes the plan only once it's gone.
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
          {/* The term is the heading; with more than one, it opens a menu of them. "Your plan" names it for screen readers. */}
          <h2 id="plan-panel-title" className="course-panel-title plan-term-title">
            <span className="sr-only">Your plan, </span>
            {term && terms.length > 1 ? (
              <TermMenu
                terms={terms.map((item) => ({ term: item, count: plan.filter((entry) => entry.course.term === item).length }))}
                current={term}
                onPick={showPlanTerm}
              />
            ) : (
              term ?? 'Your plan'
            )}
          </h2>
          <p className="course-panel-sub">
            <span>{week.length} {week.length === 1 ? 'course' : 'courses'}</span>
            <span>{credits} {credits === 1 ? 'credit' : 'credits'}</span>
            {alternatives.length > 0 && <span>{alternatives.length} {alternatives.length === 1 ? 'alternative' : 'alternatives'}</span>}
          </p>
        </div>
        <div className="course-panel-tools">
          {actions}
          <button ref={closeRef} type="button" aria-label="Close plan" onClick={onClose} className="course-panel-close">
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      <div ref={bodyRef} className={cn('plan-body soft-scroll', stacked && 'plan-body-stacked')}>
      <div className="plan-week-pane">
        {body.height > 0 && (
          <WeekCalendar
            entries={week}
            colorOf={colorOf}
            onPick={(courseId, anchor) => {
              setHighlight(courseId);
              openCourse(courseId, anchor);
            }}
            fitHeight={weekHeight}
          />
        )}
      </div>

      <section aria-labelledby="plan-week-label" className="plan-list soft-scroll">
        <h3 id="plan-week-label" className="plan-pane-label">
          Your week
          <span>{week.length} of {WEEK_SIZE}</span>
        </h3>

        {overlaps.map((overlap) => {
          const fix = freeSection(overlap.entry, week) ?? freeSection(overlap.with, week);
          const fixing = fix && overlap.entry.course.sections.includes(fix) ? overlap.entry : overlap.with;
          return (
            <p key={`${overlap.entry.course.id}-${overlap.with.course.id}`} className="plan-overlap">
              <strong>Overlap</strong> {overlap.entry.course.code} and {overlap.with.course.code} both meet {dayNames(overlap.days)}.{' '}
              {fix && (
                <button type="button" onClick={() => chooseSection(fixing.course.id, fix.name)} className="plan-fix">
                  Move {fixing.course.code} to section {fix.name}
                </button>
              )}
            </p>
          );
        })}

        {entries.length === 0 && (
          <p className="course-panel-muted">Nothing here yet. Add courses with the + beside any course the advisor suggests.</p>
        )}
        {week.length > 0 && (
          <ul className="plan-rows">
            {week.map((entry) => (
              <PlanRow
                key={entry.course.id}
                entry={entry}
                color={colorOf(entry)}
                overlaps={conflictsFor(entry, week).map((conflict) => conflict.with.course.code)}
                highlighted={highlight === entry.course.id}
                opened={popover?.id === entry.course.id}
                onOpen={(anchor) => openCourse(entry.course.id, anchor)}
                weekFull={weekFull}
                onSection={(section) => chooseSection(entry.course.id, section)}
                onMove={(slot) => moveInPlan(entry.course.id, slot)}
                onRemove={() => removeFromPlan(entry.course.id)}
              />
            ))}
          </ul>
        )}
        {alternatives.length > 0 && (
          <section aria-labelledby="plan-alternatives" className="plan-alternatives">
            <h4 id="plan-alternatives" className="plan-group-label">
              Alternatives <span>{alternatives.length}</span>
            </h4>
            <p className="plan-group-hint">Backups, kept off your week.</p>
            <ul className="plan-rows">
              {alternatives.map((entry) => (
                <PlanRow
                  key={entry.course.id}
                  entry={entry}
                  // What it would clash with if it went on the week.
                  overlaps={conflictsFor(entry, week).map((conflict) => conflict.with.course.code)}
                  highlighted={highlight === entry.course.id}
                  opened={popover?.id === entry.course.id}
                  onOpen={(anchor) => openCourse(entry.course.id, anchor)}
                  weekFull={weekFull}
                  onSection={(section) => chooseSection(entry.course.id, section)}
                  onMove={(slot) => moveInPlan(entry.course.id, slot)}
                  onRemove={() => removeFromPlan(entry.course.id)}
                />
              ))}
            </ul>
          </section>
        )}
      </section>
      </div>

      {opened && popover && (
        <PlanCoursePopover
          key={opened.course.id}
          entry={opened}
          anchor={popover.anchor}
          color={opened.slot === 'week' ? colorOf(opened) : undefined}
          overlaps={conflictsFor(opened, week).map((conflict) => conflict.with.course.code)}
          weekFull={weekFull}
          onMove={(slot) => moveInPlan(opened.course.id, slot)}
          onRemove={() => {
            removeFromPlan(opened.course.id);
            setPopover(null);
          }}
          onClose={closePopover}
        />
      )}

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
        className="course-panel course-panel-side plan-panel-wide"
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
        className="course-panel course-panel-sheet plan-sheet"
      >
        {content}
      </motion.div>
    </>
  );
}

/** Hour heights between which the week stretches to fill its pane. At the top, a 50-minute class shows its code, title, and time. */
const MIN_HOUR = 44;
/** With room for hours at least this tall, the week shows more of the day rather than stretching them. */
const COMFORT_HOUR = 72;
/** Extra hours come from a usual class day first (8 to 6), then the evening up to 9. */
const DAY_START = 8;
const DAY_END = 18;
const EVENING_END = 21;
/** The day names above the grid, the room left under its last line, and the card's padding around them. */
const DAYS_HEIGHT = 70;

/** The inner size of a pane, kept current as the window or sheet changes size. */
function usePaneSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Short hour labels for a narrow column: "9am", then just "10", "11", and "12pm" at noon. */
function clock(minutes: number, first: boolean) {
  const hour = Math.floor(minutes / 60);
  const suffix = first || hour === 12 ? (hour < 12 ? 'am' : 'pm') : '';
  return (
    <>
      {hour % 12 || 12}
      {suffix && <small>{suffix}</small>}
    </>
  );
}

/** Mon–Fri with hours down the side, straight on the panel. Overlapping classes share their slot side by side. */
function WeekCalendar({ entries, colorOf, onPick, fitHeight }: { entries: PlanEntry[]; colorOf: (entry: PlanEntry) => Block['color']; onPick: (courseId: string, anchor: HTMLElement) => void; fitHeight: number }) {
  const days = weekBlocks(entries, colorOf);
  const all = days.flat();
  // Just the hours the classes use, so the week fits its pane without shrinking them: at least
  // six, widened evenly around the classes, and the usual 8 to 5 before there are any.
  let first = all.length > 0 ? Math.min(...all.map((block) => Math.floor(block.start / 60))) : 8;
  let last = all.length > 0 ? Math.max(...all.map((block) => Math.ceil(block.end / 60))) : 17;
  while (last - first < 6) {
    if (first > 7 && (last - first) % 2 === 0) first -= 1;
    else last += 1;
  }
  // A tall pane shows more of the day, so the week reaches the bottom instead of stopping short.
  const room = fitHeight - DAYS_HEIGHT;
  while (room / (last - first + 1) >= COMFORT_HOUR) {
    if (first > DAY_START) first -= 1;
    else if (last < DAY_END) last += 1;
    else if (last < EVENING_END) last += 1;
    else break;
  }
  const hours = Array.from({ length: last - first + 1 }, (_, index) => (first + index) * 60);
  // Then the hours stretch to fill exactly what's left.
  const hourHeight = room > 0 ? Math.max(MIN_HOUR, Math.floor(room / (last - first))) : COMFORT_HOUR;
  const top = (minutes: number) => ((minutes - first * 60) / 60) * hourHeight;

  return (
    <figure className="plan-week" aria-label="Weekly schedule">
      <div className="plan-week-days" aria-hidden="true">
        <span />
        {weekdays.map((day) => <span key={day.key}>{day.key}</span>)}
      </div>
      <div className="plan-week-grid" aria-hidden="true" style={{ height: (hours.length - 1) * hourHeight }}>
        <div className="plan-week-times">
          {hours.map((minutes, index) => <span key={minutes} style={{ top: top(minutes) }}>{clock(minutes, index === 0)}</span>)}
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
                  onClick={(event) => onPick(block.entry.course.id, event.currentTarget)}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: EASE, delay: day * 0.04 }}
                  className={cn('plan-block', block.columns > 1 && 'plan-block-split', height < 56 && 'plan-block-short', height >= 80 && 'plan-block-tall', height >= 120 && 'plan-block-long')}
                  // Position comes in as variables: side by side on wide screens, stacked on phones (see index.css).
                  style={{
                    ['--top' as string]: `${top(block.start)}px`,
                    ['--height' as string]: `${height}px`,
                    ['--column' as string]: block.column,
                    ['--group-top' as string]: `${top(block.groupStart)}px`,
                    ['--group-height' as string]: `${top(block.groupEnd) - top(block.groupStart)}px`,
                    ['--columns' as string]: block.columns,
                    background: block.color.fill,
                    borderColor: block.color.border,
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
  /** The course's calendar color; alternatives have none, since they aren't on the week. */
  color?: Block['color'];
  /** Codes of week courses this one meets at the same time as. */
  overlaps: string[];
  highlighted: boolean;
  /** Its details card is open. */
  opened: boolean;
  onOpen: (anchor: HTMLElement) => void;
  weekFull: boolean;
  onSection: (section: string) => void;
  onMove: (slot: Slot) => void;
  onRemove: () => void;
};

/** One course in the plan, like a section row in course details, with its calendar color beside it. */
function PlanRow({ entry, color, overlaps, highlighted, opened, onOpen, weekFull, onSection, onMove, onRemove }: RowProps) {
  const { course } = entry;
  const section = sectionOf(entry);
  const meetings = meetingsOf(entry);
  const status = section && availability(section);
  const onWeek = entry.slot === 'week';

  return (
    <li id={`plan-row-${course.id}`} className={cn('plan-row', highlighted && 'plan-row-highlight', opened && 'plan-row-opened')}>
      <span aria-hidden="true" className={cn('plan-row-swatch', !color && 'plan-row-swatch-off')} style={color && { background: color.bar }} />
      <div className="min-w-0 flex-1">
        <button type="button" aria-expanded={opened} aria-haspopup="dialog" onClick={(event) => onOpen(event.currentTarget)} className="plan-row-title plan-row-open">{course.title}</button>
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
        <p className={cn('plan-row-when', overlaps.length > 0 && 'plan-row-when-overlap')}>
          {section ? (meetings.length > 0 ? shortSchedule(meetings) : 'Meeting time not listed') : 'Sections not yet listed'}
          {overlaps.length > 0 && <span> · Overlaps {overlaps.join(', ')}</span>}
        </p>
        {!onWeek && weekFull && <p className="plan-row-full">Your week is full. Move a course off it to add this one.</p>}
      </div>
      <div className="plan-row-tools">
        {onWeek ? (
          <button type="button" title="Make it an alternative" aria-label={`Make ${course.code} an alternative`} onClick={() => onMove('alternative')} className="course-panel-close">
            <ArrowDownToLine aria-hidden="true" />
          </button>
        ) : (
          <button type="button" title={weekFull ? 'Your week is full' : 'Add to your week'} aria-label={`Add ${course.code} to your week`} disabled={weekFull} onClick={() => onMove('week')} className="course-panel-close">
            <ArrowUpToLine aria-hidden="true" />
          </button>
        )}
        <button type="button" title="Remove from plan" aria-label={`Remove ${course.code} from plan`} onClick={onRemove} className="course-panel-close">
          <Trash2 aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

type PopoverProps = {
  entry: PlanEntry;
  anchor: HTMLElement;
  color?: Block['color'];
  overlaps: string[];
  weekFull: boolean;
  onMove: (slot: Slot) => void;
  onRemove: () => void;
  onClose: () => void;
};

/**
 * A planned course's details in a card beside the title or block that opened it: when and where it
 * meets, who teaches it, seats, overlaps, and prerequisites, with moving and removing it at the top.
 */
function PlanCoursePopover({ entry, anchor, color, overlaps, weekFull, onMove, onRemove, onClose }: PopoverProps) {
  const { course } = entry;
  const section = sectionOf(entry);
  const status = section && availability(section);
  const onWeek = entry.slot === 'week';

  return (
    <CoursePopover anchor={anchor} labelledBy={`plan-pop-${course.id}`} onClose={onClose}>
      <div className="plan-pop-tools">
        {onWeek ? (
          <button type="button" title="Make it an alternative" aria-label={`Make ${course.code} an alternative`} onClick={() => onMove('alternative')} className="course-panel-close">
            <ArrowDownToLine aria-hidden="true" />
          </button>
        ) : (
          <button type="button" title={weekFull ? 'Your week is full' : 'Add to your week'} aria-label={`Add ${course.code} to your week`} disabled={weekFull} onClick={() => onMove('week')} className="course-panel-close">
            <ArrowUpToLine aria-hidden="true" />
          </button>
        )}
        <button type="button" title="Remove from plan" aria-label={`Remove ${course.code} from plan`} onClick={onRemove} className="course-panel-close">
          <Trash2 aria-hidden="true" />
        </button>
        <button data-autofocus type="button" title="Close" aria-label="Close" onClick={onClose} className="course-panel-close">
          <X aria-hidden="true" />
        </button>
      </div>

      <div className="plan-pop-head">
        <span aria-hidden="true" className={cn('plan-pop-swatch', !color && 'plan-pop-swatch-off')} style={color && { background: color.bar }} />
        <div className="min-w-0">
          <h3 id={`plan-pop-${course.id}`} className="plan-pop-title">{course.title}</h3>
          <p className="plan-pop-sub">
            {course.code} · {course.term} · {course.credits} {course.credits === 1 ? 'credit' : 'credits'} · {onWeek ? 'On your week' : 'Alternative'}
          </p>
        </div>
      </div>

      <ul className="plan-pop-rows">
        <li>
          <Clock aria-hidden="true" />
          <div>
            {section ? section.schedule.split('; ').map((part) => <span key={part} className="block">{part}</span>) : 'Sections not yet listed'}
            {section && <span className="plan-pop-muted">Section {section.name}</span>}
          </div>
        </li>
        {section?.location && <li><MapPin aria-hidden="true" /><div>{section.location}</div></li>}
        {section?.instructor && <li><UserRound aria-hidden="true" /><div>{section.instructor}</div></li>}
        {status && <li><Users aria-hidden="true" /><div className={`course-seats-${status.tone}`}>{status.label}{section && ` of ${section.capacity}`}</div></li>}
        {overlaps.length > 0 && (
          <li className="plan-pop-warn">
            <TriangleAlert aria-hidden="true" />
            <div>{onWeek ? 'Overlaps' : 'Would overlap'} {overlaps.join(', ')}</div>
          </li>
        )}
        <li><ListChecks aria-hidden="true" /><div><span className="plan-pop-muted">Prerequisites</span>{course.prerequisites}</div></li>
        {course.description && <li><AlignLeft aria-hidden="true" /><div className="plan-pop-desc">{course.description}</div></li>}
      </ul>
    </CoursePopover>
  );
}

type TermMenuProps = {
  terms: { term: string; count: number }[];
  current: string;
  onPick: (term: string) => void;
};

/**
 * The plan's heading when it spans terms: the current term with a chevron, opening a menu of every
 * term and how many courses each has. Arrow keys move through it, Enter picks, and Escape or a
 * press elsewhere closes it without closing the plan.
 */
function TermMenu({ terms, current, onPick }: TermMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[Math.max(0, terms.findIndex((item) => item.term === current))]?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, terms, current]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      // Stops here, so the plan's own Escape doesn't close the panel too.
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const at = itemRefs.current.findIndex((item) => item === document.activeElement);
    const next = (at + (event.key === 'ArrowDown' ? 1 : -1) + terms.length) % terms.length;
    itemRefs.current[next]?.focus();
  };

  return (
    <span ref={wrapRef} className="plan-term-wrap" onKeyDown={open ? onKeyDown : undefined}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="plan-term-button"
      >
        {current}
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <span role="menu" aria-label="Semester" className="plan-term-menu">
          {terms.map((item, index) => (
            <button
              key={item.term}
              ref={(node) => { itemRefs.current[index] = node; }}
              type="button"
              role="menuitemradio"
              aria-checked={item.term === current}
              onClick={() => {
                onPick(item.term);
                close();
              }}
              className="plan-term-item"
            >
              <Check aria-hidden="true" className={cn(item.term !== current && 'invisible')} />
              <span className="flex-1">{item.term}</span>
              <span className="plan-term-count">{item.count} {item.count === 1 ? 'course' : 'courses'}</span>
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
