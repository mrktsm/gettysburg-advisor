// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { ChatEvent, Message } from '../types';
import { isPlannerEvent, type PlannerSnapshot } from '../types/planner';
import { classDemoClient, classDemoPrompts, createClassDemo, nextClassDemoPrompt } from './classDemo';
import { conflictsFor, weekOf } from './plan';
import { groupIntoTurns } from './turns';

it('seeds a completed replay with four conflict-free courses and the attached follow-up', () => {
  const opening = createClassDemo(false);
  const finished = createClassDemo(true);
  expect(opening.entries).toEqual([]);
  expect(opening.messages).toEqual([]);
  expect(finished.messages[1]?.parts).toContainEqual(expect.objectContaining({ type: 'courses' }));
  const week = weekOf(finished.entries, finished.term);
  expect(week).toHaveLength(4);
  expect(week.flatMap((entry) => conflictsFor(entry, week))).toEqual([]);
  expect(week.find(({ course }) => course.code === 'PSYCH 101')?.section).toBe('A');
  expect(finished.entries.find(({ slot }) => slot === 'alternative')?.course.code).toBe('PHIL 101');
  expect(finished.messages.find(({ about }) => about)?.about?.code).toBe('PSYCH 101');
});

it('recommends courses, builds a plan, and fixes the clash for the attached course', async () => {
  vi.useFakeTimers();
  try {
    const { entries, term } = createClassDemo(false);
    const planner: PlannerSnapshot = { entries, term: null, open: false, revision: 0 };
    async function run(content: string, about?: Message['about'], plan = planner) {
      const events: ChatEvent[] = [];
      for await (const event of classDemoClient.stream(
        [{ id: 'user', role: 'user', content, about }], new AbortController().signal, undefined, plan,
      )) events.push(event);
      return events;
    }
    const finding = run(classDemoPrompts[0]);
    await vi.runAllTimersAsync();
    expect(await finding).toContainEqual(expect.objectContaining({ type: 'courses', courses: expect.arrayContaining([
      expect.objectContaining({ code: 'PSYCH 101' }),
    ]) }));
    expect((await finding).find(isPlannerEvent)).toBeUndefined();

    const adding = run(classDemoPrompts[1]);
    await vi.runAllTimersAsync();
    const add = (await adding).find(isPlannerEvent);
    expect(add?.planner.revision).toBe(1);
    const week = weekOf(add?.planner.entries ?? [], term);
    const psychology = week.find(({ course }) => course.code === 'PSYCH 101');
    expect(psychology?.section).toBe('D');
    expect(psychology && conflictsFor(psychology, week)[0]?.with.course.code).toBe('CS 221');

    if (!add) throw new Error('The build prompt did not open the plan.');
    const wrongCourse = run(classDemoPrompts[2], { code: 'MATH 212', title: 'Linear Algebra', term }, add.planner);
    await vi.runAllTimersAsync();
    expect((await wrongCourse).find(isPlannerEvent)).toBeUndefined();

    const fixing = run(classDemoPrompts[2], { code: 'PSYCH 101', title: 'Introduction to Psychology', term }, add.planner);
    await vi.runAllTimersAsync();
    const repaired = (await fixing).find(isPlannerEvent);
    expect(repaired?.planner.entries.find(({ course }) => course.code === 'PSYCH 101')?.section).toBe('A');
  } finally {
    vi.useRealTimers();
  }
});

it('offers the next paste only after a prepared reply succeeds', () => {
  const turns = groupIntoTurns(createClassDemo(true).messages);
  const [find, build, fix] = turns;
  const attachment = fix.user.about ?? null;

  expect(nextClassDemoPrompt([], null)).toBe(classDemoPrompts[0]);
  expect(nextClassDemoPrompt([{ user: find.user }], null)).toBe(classDemoPrompts[0]);
  expect(nextClassDemoPrompt([find], null)).toBe(classDemoPrompts[1]);
  expect(nextClassDemoPrompt([find, { user: build.user }], null)).toBe(classDemoPrompts[1]);
  expect(nextClassDemoPrompt([find, build], attachment)).toBe(classDemoPrompts[2]);
  expect(nextClassDemoPrompt([find, build], null)).toBe('Can you fix the Psychology clash and show me the updated plan?');

  const interrupted = { ...fix.assistant!, activity: { ...fix.assistant!.activity!, outcome: 'stopped' as const } };
  expect(nextClassDemoPrompt([find, build, { user: fix.user, assistant: interrupted }], attachment)).toBe(classDemoPrompts[2]);
  expect(nextClassDemoPrompt(turns, null)).toBeUndefined();
});
