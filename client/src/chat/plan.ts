import type { CourseCardData } from '../types/course';
import { parseSchedule, weekdays, type Meeting } from './schedule';

/**
 * Where a planned course sits: on the week (the courses the student means to take, shown on the
 * calendar) or among the alternatives listed below it (backups, kept off the calendar).
 */
export type Slot = 'week' | 'alternative';

/** A course in the student's plan, with the section they'd take and where it sits. */
export type PlanEntry = { course: CourseCardData; section: string; slot: Slot };

/**
 * A usual full load at Gettysburg. New courses go on the week until it has four, then become
 * alternatives; the student can still move more onto the week themselves, for a heavier term.
 */
export const WEEK_SIZE = 4;

const SEASONS: Record<string, number> = { winter: 0, spring: 1, summer: 2, fall: 3 };

/** Sorts terms by date, as "Fall 2026" before "Spring 2027"; a term it can't read goes last. */
export function byTermDate(a: string, b: string) {
  const key = (term: string) => {
    const match = term.toLowerCase().match(/(winter|spring|summer|fall)\W*(\d{4})/);
    return match ? Number(match[2]) * 10 + SEASONS[match[1]] : Number.MAX_SAFE_INTEGER;
  };
  return key(a) - key(b);
}

/** The courses on one term's week, in plan order. */
export function weekOf(plan: PlanEntry[], term: string) {
  return plan.filter((entry) => entry.course.term === term && entry.slot === 'week');
}

/** Where a newly added course goes: the week while it has room, otherwise the alternatives. */
export function slotForNew(plan: PlanEntry[], term: string): Slot {
  return weekOf(plan, term).length < WEEK_SIZE ? 'week' : 'alternative';
}

/**
 * Moves a course onto the week or off it, to the end of its new group. Nothing else moves, so a
 * course only comes off the week when the student takes it off, and the week can go past four.
 */
export function moveToSlot(plan: PlanEntry[], courseId: string, slot: Slot): PlanEntry[] {
  const entry = plan.find((item) => item.course.id === courseId);
  if (!entry || entry.slot === slot) return plan;
  return [...plan.filter((item) => item !== entry), { ...entry, slot }];
}

type Section = CourseCardData['sections'][number];

/** Where two plan courses meet at the same time. */
export type Conflict = { with: PlanEntry; days: number[] };

/**
 * Per-course block colors, after the SRS's sample schedule (Figure 6): a pale fill, a faint border,
 * and text in a deep shade of the same color on the calendar, and the stronger color as the course's
 * dot in the list.
 */
export const PLAN_COLORS = [
  { fill: '#e7effc', border: 'rgb(59 130 246 / 26%)', bar: '#3b82f6', text: '#1d4689' },
  { fill: '#fdeedf', border: 'rgb(234 120 30 / 28%)', bar: '#f08c35', text: '#8a4210' },
  { fill: '#e5f4ea', border: 'rgb(34 160 80 / 26%)', bar: '#41ad66', text: '#1e6338' },
  { fill: '#efe8fc', border: 'rgb(139 92 246 / 26%)', bar: '#9466ee', text: '#55339c' },
  { fill: '#fbe7eb', border: 'rgb(220 80 105 / 26%)', bar: '#e0657c', text: '#962a43' },
  { fill: '#e1f3f3', border: 'rgb(20 150 150 / 26%)', bar: '#1f9e9e', text: '#11615f' },
] as const;

export function sectionOf(entry: PlanEntry): Section | undefined {
  return entry.course.sections.find((section) => section.name === entry.section) ?? entry.course.sections[0];
}

export function meetingsOf(entry: PlanEntry): Meeting[] {
  const section = sectionOf(entry);
  return section ? parseSchedule(section.schedule) : [];
}

function overlapDays(a: Meeting[], b: Meeting[]) {
  const days = new Set<number>();
  for (const x of a) for (const y of b) {
    if (x.start < y.end && y.start < x.end) x.days.filter((day) => y.days.includes(day)).forEach((day) => days.add(day));
  }
  return [...days].sort();
}

/** Every other course in the same term that meets at the same time as this one. */
export function conflictsFor(entry: PlanEntry, plan: PlanEntry[]): Conflict[] {
  const mine = meetingsOf(entry);
  return plan.flatMap((other) => {
    if (other.course.id === entry.course.id || other.course.term !== entry.course.term) return [];
    const days = overlapDays(mine, meetingsOf(other));
    return days.length > 0 ? [{ with: other, days }] : [];
  });
}

/** The first section of a course that fits around the rest of the plan, or the first section. */
export function bestSection(course: CourseCardData, plan: PlanEntry[]) {
  const fits = course.sections.find((section) => conflictsFor({ course, section: section.name, slot: 'week' }, plan).length === 0);
  return (fits ?? course.sections[0])?.name ?? '';
}

/** Another section of this course that would clear its conflicts, if there is one. */
export function freeSection(entry: PlanEntry, plan: PlanEntry[]) {
  return entry.course.sections.find((section) =>
    section.name !== entry.section && conflictsFor({ ...entry, section: section.name }, plan).length === 0);
}

export function dayNames(days: number[]) {
  return days.map((day) => weekdays[day].key).join(', ');
}

/** A positioned block on the week grid: one meeting of one course on one day. */
export type Block = {
  entry: PlanEntry;
  color: (typeof PLAN_COLORS)[number];
  day: number;
  start: number;
  end: number;
  time: string;
  /** Side-by-side slot when blocks overlap: which column, out of how many. */
  column: number;
  columns: number;
  /** The span of the overlapping run the block is in, from its first start to its last end. */
  groupStart: number;
  groupEnd: number;
  conflict: boolean;
};

export function weekBlocks(plan: PlanEntry[], colorOf: (entry: PlanEntry) => Block['color']): Block[][] {
  return weekdays.map((_, day) => {
    const blocks = plan.flatMap((entry) => meetingsOf(entry)
      .filter((meeting) => meeting.days.includes(day))
      .map((meeting) => ({ entry, color: colorOf(entry), day, start: meeting.start, end: meeting.end, time: meeting.time, column: 0, columns: 1, conflict: false, groupStart: meeting.start, groupEnd: meeting.end })))
      .sort((a, b) => a.start - b.start || b.end - a.end);

    // Overlapping blocks share the day's width: group runs that touch, then give each a free column.
    let group: Block[] = [];
    let groupEnd = -1;
    const settle = () => {
      const columns = Math.max(1, ...group.map((block) => block.column + 1));
      const groupStart = Math.min(...group.map((block) => block.start));
      const groupEnd = Math.max(...group.map((block) => block.end));
      group.forEach((block) => { block.columns = columns; block.conflict = columns > 1; block.groupStart = groupStart; block.groupEnd = groupEnd; });
    };
    for (const block of blocks) {
      if (block.start >= groupEnd) { settle(); group = []; }
      const taken = group.filter((other) => other.end > block.start).map((other) => other.column);
      while (taken.includes(block.column)) block.column += 1;
      group.push(block);
      groupEnd = Math.max(groupEnd, block.end);
    }
    settle();
    return blocks;
  });
}

/** What adding a student's chosen courses to the plan did. */
export type PlanAddition = {
  plan: PlanEntry[];
  /** Courses that went in, each on the week or among the alternatives. */
  added: PlanEntry[];
  /**
   * Courses that were already in the plan, which are left as they were, and the semester they are
   * planned for. A course is taken once, so one planned for Fall is not added again for Spring.
   */
  already: { course: CourseCardData; planned: string }[];
  /** Courses that went on the week but meet at the same time as another course on it. */
  overlaps: { course: CourseCardData; with: string }[];
};

/**
 * Adds courses to the plan one after another, as the student would from the list: each goes on its
 * term's week while that has room, otherwise among the alternatives, in the section that best fits
 * around the week. A course already in the plan, in any semester, is skipped, so asking twice
 * changes nothing.
 */
export function addCoursesToPlan(plan: PlanEntry[], courses: CourseCardData[]): PlanAddition {
  const result: PlanAddition = { plan, added: [], already: [], overlaps: [] };
  for (const course of courses) {
    const existing = result.plan.find((entry) => entry.course.id === course.id);
    if (existing) {
      if (!result.already.some((item) => item.course.id === course.id)) result.already.push({ course, planned: existing.course.term });
      continue;
    }
    const week = weekOf(result.plan, course.term);
    const entry: PlanEntry = { course, section: bestSection(course, week), slot: slotForNew(result.plan, course.term) };
    const clash = entry.slot === 'week' ? conflictsFor(entry, week)[0] : undefined;
    if (clash) result.overlaps.push({ course, with: clash.with.course.code });
    result.plan = [...result.plan, entry];
    result.added.push(entry);
  }
  return result;
}

function joinCodes(codes: string[]) {
  return codes.length > 2 ? `${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}` : codes.join(' and ');
}

/** Words for a course that was already planned: "CS 216 was already in your plan", or for which semester. */
function alreadyText(already: PlanAddition['already']) {
  const sameTerm = already.filter((item) => item.planned === item.course.term).map((item) => item.course.code);
  const otherTerm = already.filter((item) => item.planned !== item.course.term);
  const parts: string[] = [];
  if (sameTerm.length > 0) parts.push(`${joinCodes(sameTerm)} ${sameTerm.length === 1 ? 'was' : 'were'} already in your plan.`);
  for (const item of otherTerm) parts.push(`${item.course.code} is already in your plan for ${item.planned}, so it was not added for ${item.course.term}.`);
  return parts;
}

/** The few words the plan says about an addition: what went in, what was already there, and what to watch. */
export function describeAddition({ added, already, overlaps }: PlanAddition): string {
  const parts: string[] = [];
  const onWeek = added.filter((entry) => entry.slot === 'week').map((entry) => entry.course.code);
  const alternatives = added.filter((entry) => entry.slot === 'alternative').map((entry) => entry.course.code);
  if (onWeek.length > 0) parts.push(`${joinCodes(onWeek)} added to your plan.`);
  if (alternatives.length > 0) {
    parts.push(`${joinCodes(alternatives)} added as ${alternatives.length === 1 ? 'an alternative' : 'alternatives'}. Your week is full.`);
  }
  parts.push(...alreadyText(already));
  for (const overlap of overlaps) parts.push(`${overlap.course.code} overlaps ${overlap.with}.`);
  return parts.join(' ');
}

/** What the chat says under a reply about a request: the courses that went in, and those that did not and why. */
export type PlanOutcome = { added: string[]; notAdded: string[] };

export function outcomeOf(result: PlanAddition): PlanOutcome {
  return { added: result.added.map((entry) => entry.course.code), notAdded: alreadyText(result.already) };
}
