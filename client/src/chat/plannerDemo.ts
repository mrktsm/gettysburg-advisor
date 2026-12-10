import type { Message } from '../types';
import type { CourseCardData } from '../types/course';
import type { PlanEntry } from './plan';
import catalogCourses from './plannerDemoCourses.json';

/** A catalog snapshot for a fictional student; refreshing the page restores this scenario. */
export const DEMO_TERM = 'Spring 2027';

export function createPlannerDemo(): { entries: PlanEntry[]; messages: Message[]; term: string } {
  const courses: CourseCardData[] = structuredClone(catalogCourses).map((course) => ({ ...course, eligible: true } as CourseCardData));
  const selected: Record<string, string> = { 'CS 221': 'A', 'MATH 212': 'A', 'PSYCH 101': 'D', 'ECON 103': 'A', 'PHIL 101': 'A' };
  const entries: PlanEntry[] = courses.map((course) => ({
    course, section: selected[course.code], slot: course.code === 'PHIL 101' ? 'alternative' : 'week',
  }));
  const intro = 'Here are options for Spring 2027. Check the listed prerequisites before registering; these are courses to consider for your draft plan.';
  const ready = 'Your plan is open. CS 221 and PSYCH 101 section D overlap on Monday and Wednesday. We can try a different psychology section or move a course to alternatives.';
  return {
    entries,
    term: DEMO_TERM,
    messages: [
      { id: 'demo-intro', role: 'user', content: 'I’m a Computer Science major planning Spring 2027. I’ve completed CS 112 and CS 216. I’d like CS 221, linear algebra, and some courses outside my major. Show me a few options.' },
      { id: 'demo-options', role: 'assistant', content: intro,
        parts: [{ type: 'text', text: intro }, { type: 'courses', courses }] },
      { id: 'demo-plan-request', role: 'user', content: 'Put CS 221 section A, MATH 212 section A, PSYCH 101 section D, and ECON 103 section A on my week. Keep PHIL 101 section A as an alternative, and show my plan.' },
      { id: 'demo-plan-ready', role: 'assistant', content: ready, parts: [
        { type: 'plan_update', text: 'Spring 2027 plan ready · 4 courses on your week · PHIL 101 saved as an alternative.' },
        { type: 'text', text: ready },
      ] },
    ],
  };
}
