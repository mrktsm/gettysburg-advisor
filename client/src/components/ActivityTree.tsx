import { useId, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  Circle,
  List,
  ListEnd,
  Search,
  Trash2,
} from 'lucide-react';
import type { ActivityStep, ActivityTrace, ToolCall } from '../types';
import { activityLabel, checkedSections, courseSearchSubject, PLANNER_TOOLS } from '../chat/activity';
import './activity-tree.css';

/** Longest row text we'll render; the row also clips with an ellipsis, this just caps the DOM. */
const MAX_LABEL_LENGTH = 72;

/**
 * A receipt repeats the semester the student is already looking at
 * ("PSYCH 101 · Spring 2027 changed to section A"), which is noise in a one-line row.
 */
const REPEATED_TERM = /\s*·\s*(?:Fall|Spring|Summer|Winter|January|May)\s+\d{4}/gi;

/** `001908-CS 221-Spring 2027` and plain `CS 221` both yield `CS 221`. */
const COURSE_CODE = /\b([A-Z]{2,5})\s*-?\s*(\d{3}[A-Z]?)\b/;

/** Keys the planner tools use for the course they act on. */
const COURSE_KEYS = ['code', 'course_code', 'course_id', 'courseId', 'course'];

function tidy(text: string) {
  return text.trim().replace(/\s+/g, ' ');
}

function clamp(text: string) {
  return text.length > MAX_LABEL_LENGTH ? `${text.slice(0, MAX_LABEL_LENGTH - 1).trimEnd()}…` : text;
}

/**
 * The course code out of whatever argument carries it, never the raw id: a student
 * reads "CS 221", not "001908-CS 221-Spring 2027". Null whenever the arguments aren't
 * what we expect, so the row falls back to a label without a code rather than breaking.
 */
function courseCode(tool: ToolCall): string | null {
  for (const key of COURSE_KEYS) {
    const value = tool.arguments[key];
    if (typeof value !== 'string') continue;

    const match = value.match(COURSE_CODE);
    if (match) return `${match[1]} ${match[2]}`;
  }
  return null;
}

function sectionLetter(tool: ToolCall): string | null {
  const value = tool.arguments.section ?? tool.arguments.section_code ?? tool.arguments.section_id;
  if (typeof value !== 'string') return null;

  const trimmed = tidy(value);
  return trimmed && trimmed.length <= 6 ? trimmed : null;
}

/**
 * The confirmation the planner actually returned, or null. This is the only thing in the
 * tree that may read as a change that stuck: a call can finish without having edited
 * anything, so `status: 'done'` on its own never earns a past-tense claim.
 */
function successText(step: ActivityStep): string | null {
  if (step.status !== 'done') return null;

  const raw = step.result;
  if (typeof raw !== 'string') return null;

  const text = tidy(raw).replace(REPEATED_TERM, '').replace(/\s+\./g, '.').replace(/\.$/, '');
  return text ? clamp(text) : null;
}

/**
 * What a finished call was: past tense for the reads, which plainly happened, and the
 * imperative for the edits ("Move ECON 103 to alternatives"), which only the planner's
 * own confirmation can report as done. Unknown tools fall back to the running label,
 * so a new tool on the server can't render something that claims too much.
 */
function finishedLabel(step: ActivityStep): string {
  const code = courseCode(step);

  switch (step.name) {
    case 'get_plan':
      return 'Checked your plan';
    case 'show_plan':
    case 'show_plan_course':
      return 'Opened your planner';
    case 'hide_plan':
      return 'Closed your planner';
    case 'lookup_course':
      return code ? `Looked up ${code}` : 'Looked up the course';
    case 'lookup_term':
      return 'Checked the semester';
    case 'search_courses': {
      const subject = courseSearchSubject(step);
      return subject ? `Searched ${subject} courses` : 'Searched courses';
    }
    case 'search_knowledge':
      return 'Read the catalog';
    case 'show_courses':
      return 'Made your list';
    case 'show_course_card':
      return code ? `Looked up ${code}` : 'Looked up the course';
    case 'check_schedule': {
      const sections = checkedSections(step);
      return sections ? `Checked ${sections}` : 'Checked for time conflicts';
    }
    case 'choose_plan_section': {
      const section = sectionLetter(step);
      if (code && section) return `Change ${code} to section ${section}`;
      return code ? `Change ${code} section` : 'Change the section';
    }
    case 'move_in_plan': {
      const where = step.arguments.slot === 'alternative' ? 'alternatives' : 'your week';
      return code ? `Move ${code} to ${where}` : `Move to ${where}`;
    }
    case 'add_to_plan':
      return code ? `Add ${code} to your plan` : 'Add to your plan';
    case 'remove_from_plan':
      return code ? `Remove ${code} from your plan` : 'Remove from your plan';
    default:
      return activityLabel(step);
  }
}

function rowLabel(step: ActivityStep): string {
  if (step.status === 'running') return activityLabel(step);
  return successText(step) ?? finishedLabel(step);
}

/** Whether an add or move put the course in alternatives rather than on the week. */
function toAlternatives(step: ActivityStep) {
  if (step.arguments.slot === 'alternative') return true;
  return typeof step.result === 'string' && /\balternatives?\b/i.test(step.result);
}

/** Tools that change the plan. */
const EDIT_TOOLS = new Set(['add_to_plan', 'move_in_plan', 'remove_from_plan', 'choose_plan_section']);

/** Read-only steps that can repeat many times in a row; edits always keep a row each. */
const MERGEABLE = new Set(['get_plan', 'lookup_course', 'lookup_term', 'search_courses', 'search_knowledge', 'show_courses', 'check_schedule']);

type Row = { step: ActivityStep; label: string; key: string };

/**
 * One row per step, except that a run of the same finished lookup collapses into one row:
 * "Looked up ECON 103, PHIL 101, ENG 101" or a single "Searched courses", so a long
 * search doesn't bury the changes it led to.
 */
function rowsFor(allSteps: ActivityStep[]): Row[] {
  // Showing a course card only displays what the lookup before it found, so it gets no row.
  const steps = allSteps.filter(({ name }) => name !== 'show_course_card');
  const rows: Row[] = [];
  let index = 0;
  while (index < steps.length) {
    const first = steps[index];
    let end = index + 1;
    // The step still running joins its group at once, so the row stays put while it works
    // instead of appearing on its own and then folding into the row above.
    const joins = (next: ActivityStep) => next.name === first.name && next.status !== 'error' && next.status !== 'stopped'
      && (next.name !== 'search_courses' || courseSearchSubject(next) === courseSearchSubject(first))
      && (next.name !== 'check_schedule' || checkedSections(next) === checkedSections(first));
    if (MERGEABLE.has(first.name) && first.status === 'done') {
      while (end < steps.length && joins(steps[end]) && steps[end - 1].status === 'done') end += 1;
    }
    const run = steps.slice(index, end);
    const step = run[run.length - 1];
    let label = rowLabel(step);
    if (run.length > 1 && step.status === 'done' && first.name === 'lookup_course') {
      const codes = run.map(courseCode).filter((code): code is string => Boolean(code));
      if (codes.length === run.length) label = clamp(`Looked up ${[...new Set(codes)].join(', ')}`);
    }
    // Keyed by the group's first step, so React keeps the same row as the group grows.
    rows.push({ step, label, key: first.id });
    index = end;
  }
  return rows;
}

/** Small, quiet marks: one per kind of action, never a tool name. */
function iconFor(step: ActivityStep) {
  switch (step.name) {
    case 'get_plan':
    case 'show_plan':
    case 'show_plan_course':
    case 'hide_plan':
      return CalendarDays;
    case 'lookup_course':
    case 'lookup_term':
    case 'search_courses':
      return Search;
    case 'search_knowledge':
      return BookOpen;
    case 'show_courses':
    case 'show_course_card':
      return List;
    case 'check_schedule':
      return CalendarClock;
    case 'choose_plan_section':
      return ArrowLeftRight;
    // The planner's own marks: the calendar for the week, the list for alternatives, the bin for removing.
    case 'move_in_plan':
    case 'add_to_plan':
      return toAlternatives(step) ? ListEnd : CalendarPlus;
    case 'remove_from_plan':
      return Trash2;
    default:
      return Circle;
  }
}

function headline(steps: ActivityStep[], isRunning: boolean, cancelled: boolean | undefined, changes: number, failed: boolean) {
  const hasScheduleCheck = steps.some(({ name }) => name === 'check_schedule');
  const hasPlannerTool = steps.some(({ name }) => PLANNER_TOOLS.has(name));
  if (isRunning) {
    if (steps.some(({ name }) => EDIT_TOOLS.has(name))) return 'Updating your plan';
    if (hasScheduleCheck) return 'Checking your schedule';
    return hasPlannerTool || !steps.length ? 'Updating your plan' : 'Checking the catalog';
  }

  const count = `${changes} change${changes === 1 ? '' : 's'}`;
  if (cancelled) return changes ? `Stopped · ${count}` : 'Stopped';
  if (failed || steps.some((step) => step.status === 'error')) return changes ? `Didn’t finish · ${count}` : 'Didn’t finish';
  if (changes) return `Updated your plan · ${count}`;
  if (hasScheduleCheck) return 'Checked your schedule';
  if (hasPlannerTool) return 'Checked your plan';
  if (steps.some(({ name }) => name === 'show_course_card' || name === 'lookup_course')) return 'Looked up course details';
  if (steps.some(({ name }) => name === 'show_courses')) return 'Found course options';
  return 'Checked advising information';
}

type ActivityTreeProps = {
  trace: ActivityTrace;
  isRunning: boolean;
  cancelled?: boolean;
};

/**
 * Tool activity for one reply, as a disclosure above the answer: a single
 * quiet line the student can open to see the handful of steps behind it, each on a thin
 * connector. DM Sans and the body gray, so it reads as status about the reply rather
 * than part of it, and never as a second copy of the answer.
 *
 * Open while the turn runs and closed once it's finished — the summary line is the
 * point by then — unless the student has said otherwise, which sticks for this reply.
 * Nothing here announces itself: the rows change as fast as the tools do, and the reply
 * below is what's worth hearing. The disclosure is a real button, so it's reachable and
 * readable on demand instead.
 */
export function ActivityTree({ trace, isRunning, cancelled }: ActivityTreeProps) {
  const panelId = useId();
  // Null until the student opens or closes it themselves; after that, their choice stands.
  const [choice, setChoice] = useState<boolean | null>(null);

  const steps = trace.steps;
  const changes = steps.reduce((total, step) => (successText(step) ? total + 1 : total), 0);
  const waitingOnTool = isRunning && (!steps.length || steps.some(({ status }) => status === 'running'));
  const title = headline(steps, waitingOnTool, cancelled || trace.outcome === 'stopped', changes, trace.outcome === 'error');

  // Nothing ran: no empty disclosure under the question, and none left behind after the reply.
  if (steps.length === 0) {
    if (!isRunning) return null;
    return (
      <div className="activity-tree">
        <p className="activity-tree-head activity-tree-head-plain">
          <span className="activity-tree-text shimmer" data-text={title}>
            {title}
          </span>
        </p>
      </div>
    );
  }

  // A finished reply whose whole trace is one look ("Checked your plan") leaves nothing behind, like
  // any other answer: a dropdown that opens onto its own title says nothing. Anything with more to
  // show keeps its collapsed line and chevron — several steps, any change to the plan, or a
  // reply that didn't finish.
  const rows = rowsFor(steps);
  const interrupted = cancelled || trace.outcome === 'stopped' || trace.outcome === 'error' || steps.some((step) => step.status === 'error' || step.status === 'stopped');
  if (!isRunning && !interrupted && rows.length <= 1 && !steps.some((step) => EDIT_TOOLS.has(step.name))) return null;

  const expanded = choice ?? isRunning;

  return (
    <div className="activity-tree">
      <button
        type="button"
        className="activity-tree-head"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setChoice(!expanded)}
      >
        {waitingOnTool ? (
          <span className="activity-tree-text shimmer" data-text={title}>
            {title}
          </span>
        ) : (
          <span className="activity-tree-text">{title}</span>
        )}
        <ChevronDown className="activity-tree-chevron" aria-hidden="true" />
      </button>

      {/* Kept mounted so opening and closing can animate; `inert` keeps the closed rows
          out of the tab order and off screen readers. */}
      <div
        id={panelId}
        className="activity-tree-panel"
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="activity-tree-clip">
          <ul className="activity-tree-steps">
            {rows.map(({ step, label, key }) => {
              const Icon = iconFor(step);
              const applied = Boolean(successText(step));
              // A call that stopped or failed looks exactly like one that worked without this.
              const note = step.status === 'error' ? 'didn’t finish' : step.status === 'stopped' ? 'stopped' : null;

              return (
                <li
                  key={key}
                  className="activity-tree-step"
                  data-status={step.status}
                  data-applied={applied ? 'true' : undefined}
                >
                  <Icon className="activity-tree-icon" aria-hidden="true" />
                  {step.status === 'running' ? (
                    <span className="activity-tree-label shimmer" data-text={label}>
                      {label}
                    </span>
                  ) : (
                    <span className="activity-tree-label">{label}</span>
                  )}
                  {note && <span className="activity-tree-note">{note}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
