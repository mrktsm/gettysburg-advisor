import type { CourseCardData } from '../types/course';
import type { ProgramProgress } from '../session/degreeProgress';
import { byTermDate, conflictsFor, dayNames, meetingsOf, PLAN_COLORS, sectionOf, weekBlocks, type Block, type PlanEntry } from './plan';
import { availability } from './seats';

/** One course as the PDF prints it: everything on its card, already worked out. */
export type PdfCourse = {
  id: string;
  code: string;
  title: string;
  credits: number;
  tag?: CourseCardData['tag'];
  curriculum: string[];
  /** Why it was suggested for this student, else the catalog's one-line summary. */
  note: string;
  prerequisites: string;
  restrictions?: string;
  /** Null when the registrar hasn't listed sections yet. */
  section: null | {
    name: string;
    instructor: string;
    /** One line per meeting, as the registrar wrote them. */
    meetings: string[];
    location: string;
    seats: string;
  };
  /** Its calendar color; only courses the student is taking are on the week. */
  color?: Block['color'];
  /** Codes of the courses it meets at the same time as (for an alternative: would meet if taken). */
  overlaps: string[];
};

export type PdfTerm = {
  term: string;
  credits: number;
  taking: PdfCourse[];
  alternatives: PdfCourse[];
  /** The week, Monday to Friday, for the calendar. */
  days: Block[][];
  /** The calendar's first and last hour, 24-hour clock. */
  firstHour: number;
  lastHour: number;
  /** Plain-language overlap warnings between courses being taken. */
  overlapNotes: string[];
};

/** One requirement line as the PDF prints it — a count, not the full detail
 * (named courses, resolution kind) `DegreeProgressPanel` shows on screen;
 * this is a summary page, not a requirements browser. */
export type PdfRequirementLine = {
  name: string;
  status: ProgramProgress['lines'][number]['status'];
  satisfyingCount: number;
  minCount: number;
};

export type PdfProgramProgress = {
  title: string;
  /** False for a declared/intended program with no authored requirement_seeds.json
   * checklist yet (FR-8a) — `lines` is `[]` in that case; printed as its own line
   * rather than a silently empty program. */
  available: boolean;
  lines: PdfRequirementLine[];
};

export type PdfPlan = {
  studentName: string | null;
  /** ISO date, e.g. 2026-11-08. */
  generatedOn: string;
  terms: PdfTerm[];
  /** Graduation progress (FR-37): the Gettysburg Curriculum, always included, plus every
   * *declared* (never intended — still a guess, not yet something to report progress
   * against) major/minor, in that order. */
  progress: PdfProgramProgress[];
};

/** Maps the three live progress fetches down to the PDF's own slim shape, filtering
 * majors/minors to declared-only; the curriculum has no such status (every student
 * works toward it) and is passed through as-is. */
export function buildPdfProgress(
  curriculum: ProgramProgress[], majors: ProgramProgress[], minors: ProgramProgress[],
): PdfProgramProgress[] {
  const declaredOnly = (programs: ProgramProgress[]) => programs.filter((program) => program.programStatus === 'declared');
  return [...curriculum, ...declaredOnly(majors), ...declaredOnly(minors)].map((program) => ({
    title: program.title,
    available: program.available,
    lines: program.lines.map((line) => ({
      name: line.requirement_name,
      status: line.status,
      satisfyingCount: line.satisfying_courses.length,
      minCount: line.min_count,
    })),
  }));
}

/** The calendar never shows fewer hours than this, so a lone class doesn't fill the page. */
const MIN_HOURS = 6;
/** The usual class day, before there are any classes to fit. */
const DEFAULT_FIRST = 8;

function courseOf(entry: PlanEntry, week: PlanEntry[], color?: Block['color']): PdfCourse {
  const { course } = entry;
  const section = sectionOf(entry);
  const seats = section ? availability(section) : undefined;
  return {
    id: course.id,
    code: course.code,
    title: course.title,
    credits: course.credits,
    tag: course.tag,
    curriculum: course.curriculum ?? [],
    note: (course.reason ?? course.summary ?? '').trim(),
    prerequisites: course.prerequisites,
    restrictions: course.restrictions,
    section: section
      ? {
          name: section.name,
          instructor: section.instructor,
          meetings: meetingsOf(entry).length > 0 ? section.schedule.split(';').map((part) => part.trim()).filter(Boolean) : [],
          location: section.location,
          seats: seats ? `${seats.label} of ${section.capacity}` : '',
        }
      : null,
    color,
    overlaps: conflictsFor(entry, week).map((conflict) => conflict.with.course.code),
  };
}

/** The Gettysburg Curriculum program's title, as every fetch and the on-screen panel both
 * name it — the one string that tells this entry apart from a major/minor's. */
const CURRICULUM_TITLE = 'Gettysburg Curriculum';

/** Upgrades a `not_met` Gettysburg Curriculum line to `in_progress` ("To be met") when a
 * course already in the student's own weekly schedule — "Your week", every term's `taking`
 * list, not just one term's — carries a matching curriculum tag. The backend's own
 * `in_progress` only reflects a course saved as "current" in the profile; a course only
 * added to the plan doesn't require that, so without this a course sitting right there on
 * the printed schedule could satisfy a line the PDF still calls "not met". Only ever
 * touches the curriculum entry — majors/minors are untouched, and only this function (run
 * while building the PDF, i.e. only when the student presses Summarize) ever applies it;
 * the live Degree Progress panel keeps showing the backend's own status unchanged. */
function reflectWeekOnCurriculum(progress: PdfProgramProgress[], terms: PdfTerm[]): PdfProgramProgress[] {
  const coveredByWeek = new Set(terms.flatMap((term) => term.taking.flatMap((course) => course.curriculum)));
  return progress.map((program) => {
    if (program.title !== CURRICULUM_TITLE) return program;
    return {
      ...program,
      lines: program.lines.map((line) =>
        line.status === 'not_met' && coveredByWeek.has(line.name) ? { ...line, status: 'in_progress' as const } : line,
      ),
    };
  });
}

/** The hours the calendar covers: every class fits, at least six hours, and the usual 8 to 5 when empty. */
export function calendarHours(days: Block[][]) {
  const blocks = days.flat();
  let first = blocks.length > 0 ? Math.min(...blocks.map((block) => Math.floor(block.start / 60))) : DEFAULT_FIRST;
  let last = blocks.length > 0 ? Math.max(...blocks.map((block) => Math.ceil(block.end / 60))) : DEFAULT_FIRST + MIN_HOURS;
  // Widen evenly around the classes, as the planner's own week does.
  while (last - first < MIN_HOURS) {
    if (first > 7 && (last - first) % 2 === 0) first -= 1;
    else last += 1;
  }
  return { firstHour: first, lastHour: last };
}

/**
 * The whole plan as printable pages, one per semester in date order. In each, the courses the student
 * is taking (the planner's week) come first, in plan order with the same colors as the calendar, then
 * the alternatives, which have no color since they aren't on the week.
 */
export function buildPlanPdf(
  plan: PlanEntry[],
  options: { studentName?: string | null; now?: Date; progress?: PdfProgramProgress[] } = {},
): PdfPlan {
  const termNames = [...new Set(plan.map((entry) => entry.course.term))].sort(byTermDate);
  const terms = termNames.map((term) => {
    const entries = plan.filter((entry) => entry.course.term === term);
    const week = entries.filter((entry) => entry.slot === 'week');
    const alternatives = entries.filter((entry) => entry.slot === 'alternative');
    const colorOf = (entry: PlanEntry) => PLAN_COLORS[Math.max(0, week.indexOf(entry)) % PLAN_COLORS.length];
    const days = weekBlocks(week, colorOf);
    const overlapNotes = week.flatMap((entry, index) => conflictsFor(entry, week)
      .filter((conflict) => week.indexOf(conflict.with) > index)
      .map((conflict) => `${entry.course.code} and ${conflict.with.course.code} both meet ${dayNames(conflict.days)}.`));
    return {
      term,
      credits: week.reduce((sum, entry) => sum + entry.course.credits, 0),
      taking: week.map((entry) => courseOf(entry, week, colorOf(entry))),
      alternatives: alternatives.map((entry) => courseOf(entry, week)),
      days,
      ...calendarHours(days),
      overlapNotes,
    };
  });
  return {
    studentName: options.studentName?.trim() || null,
    generatedOn: (options.now ?? new Date()).toISOString().slice(0, 10),
    progress: reflectWeekOnCurriculum(options.progress ?? [], terms),
    terms,
  };
}

/** "course-plan-2026-11-08.pdf" */
export function planPdfFilename(generatedOn: string) {
  return `course-plan-${generatedOn}.pdf`;
}
