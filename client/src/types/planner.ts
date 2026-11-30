import type { PlanEntry } from '../chat/plan';

export type PlannerSnapshot = {
  revision: number;
  entries: PlanEntry[];
  term: string | null;
  open: boolean;
};

/** Applied in stream order only if the student hasn't edited the plan in the meantime. */
export type PlannerEvent = {
  type: 'planner';
  baseRevision: number;
  planner: PlannerSnapshot;
  message: string;
  focusId?: string;
  announce?: boolean;
};

/** Validate network state before it can replace the shared planner. */
export function isPlannerEvent(value: unknown): value is PlannerEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Partial<PlannerEvent>;
  const plan = event.planner;
  if (event.type !== 'planner' || !Number.isSafeInteger(event.baseRevision) || (event.baseRevision ?? -1) < 0
    || typeof event.message !== 'string' || !event.message.trim() || !plan
    || plan.revision !== event.baseRevision! + 1 || typeof plan.open !== 'boolean'
    || !(plan.term === null || typeof plan.term === 'string')
    || !Array.isArray(plan.entries) || plan.entries.length > 80
    || (event.focusId !== undefined && typeof event.focusId !== 'string')
    || (event.announce !== undefined && typeof event.announce !== 'boolean')) return false;
  const ids = new Set<string>();
  return plan.entries.every((entry) => {
    const course = entry?.course;
    if (!course || typeof course.id !== 'string' || !course.id || ids.has(course.id)
      || !['code', 'title', 'term', 'summary', 'description', 'prerequisites'].every((key) => typeof course[key as keyof typeof course] === 'string')
      || !Number.isFinite(course.credits) || course.credits < 0 || !Array.isArray(course.sections)
      || typeof entry.section !== 'string' || !['week', 'alternative'].includes(entry.slot)) return false;
    ids.add(course.id);
    return course.sections.every((section) => section && ['name', 'instructor', 'schedule', 'location'].every((key) => typeof section[key as keyof typeof section] === 'string')
      && Number.isInteger(section.seats) && section.seats >= 0 && Number.isInteger(section.capacity) && section.capacity >= 0)
      && (course.sections.length ? course.sections.some((section) => section.name === entry.section) : entry.section === '');
  }) && (event.focusId === undefined || ids.has(event.focusId));
}
