import { describe, expect, it } from 'vitest';
import { conflictsFor, freeSection, weekOf } from './plan';
import { createPlannerDemo } from './plannerDemo';
import { isPlannerEvent } from '../types/planner';

describe('classroom planner scenario', () => {
  it('starts with a valid four-course week, one alternative, and only the intended conflict', () => {
    const seed = createPlannerDemo();
    const week = weekOf(seed.entries, seed.term);
    expect(week).toHaveLength(4);
    expect(seed.entries.filter((entry) => entry.slot === 'alternative').map((entry) => entry.course.code)).toEqual(['PHIL 101']);
    expect(isPlannerEvent({ type: 'planner', baseRevision: 0, message: 'Demo ready.', planner: { revision: 1, entries: seed.entries, term: seed.term, open: true } })).toBe(true);
    expect(week.filter((entry) => conflictsFor(entry, week).length).map((entry) => entry.course.code).sort()).toEqual(['CS 221', 'PSYCH 101']);
    const psych = week.find((entry) => entry.course.code === 'PSYCH 101')!;
    const alternativeSection = freeSection(psych, week);
    expect(alternativeSection?.name).toBe('A');
    expect(conflictsFor({ ...psych, section: alternativeSection!.name }, week)).toHaveLength(0);
  });

  it('restores fresh copies of the same history and plan for rehearsal', () => {
    const first = createPlannerDemo();
    first.entries[0].course.title = 'Changed during rehearsal';
    first.messages.pop();
    const restored = createPlannerDemo();
    expect(restored.entries[0].course.title).not.toBe('Changed during rehearsal');
    expect(restored.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(restored.messages.at(-1)?.content).toContain('overlap');
  });
});
