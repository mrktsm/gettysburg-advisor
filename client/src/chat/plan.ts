import type { CourseCardData } from '../types/course';
import { parseSchedule, weekdays, type Meeting } from './schedule';

/** A course in the student's plan, with the section they'd take. */
export type PlanEntry = { course: CourseCardData; section: string };

type Section = CourseCardData['sections'][number];

/** Where two plan courses meet at the same time. */
export type Conflict = { with: PlanEntry; days: number[] };

/**
 * Per-course block colors, after the SRS's sample schedule (Figure 6): a pale fill, a faint
 * border, and a stronger bar down the left edge, in blue, orange, green, purple, and rose.
 */
export const PLAN_COLORS = [
  { fill: '#eef4fd', border: 'rgb(59 130 246 / 22%)', bar: '#3b82f6' },
  { fill: '#fff4ea', border: 'rgb(234 120 30 / 24%)', bar: '#f08c35' },
  { fill: '#edf8f1', border: 'rgb(34 160 80 / 22%)', bar: '#41ad66' },
  { fill: '#f4effd', border: 'rgb(139 92 246 / 22%)', bar: '#9466ee' },
  { fill: '#fdf0f2', border: 'rgb(220 80 105 / 22%)', bar: '#e0657c' },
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
  const fits = course.sections.find((section) => conflictsFor({ course, section: section.name }, plan).length === 0);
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
  conflict: boolean;
};

export function weekBlocks(plan: PlanEntry[], colorOf: (entry: PlanEntry) => Block['color']): Block[][] {
  return weekdays.map((_, day) => {
    const blocks = plan.flatMap((entry) => meetingsOf(entry)
      .filter((meeting) => meeting.days.includes(day))
      .map((meeting) => ({ entry, color: colorOf(entry), day, start: meeting.start, end: meeting.end, time: meeting.time, column: 0, columns: 1, conflict: false })))
      .sort((a, b) => a.start - b.start || b.end - a.end);

    // Overlapping blocks share the day's width: group runs that touch, then give each a free column.
    let group: Block[] = [];
    let groupEnd = -1;
    const settle = () => {
      const columns = Math.max(1, ...group.map((block) => block.column + 1));
      group.forEach((block) => { block.columns = columns; block.conflict = columns > 1; });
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
