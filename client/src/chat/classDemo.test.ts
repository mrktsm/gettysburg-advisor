// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChatEvent, Message } from '../types';
import { isPlannerEvent, type PlannerSnapshot } from '../types/planner';
import { classDemoClient, classDemoProfile, classDemoPrompts, createClassDemo, nextClassDemoPrompt } from './classDemo';
import { conflictsFor, weekOf } from './plan';
import { groupIntoTurns } from './turns';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Earlier steps of the finished walkthrough, so a message is answered as step `step`. */
const historyBefore = (step: number) => createClassDemo(true).messages.slice(0, step * 2);

async function run(content: string, planner?: PlannerSnapshot, about?: Message['about'], step = classDemoPrompts.indexOf(content as never)) {
  const events: ChatEvent[] = [];
  const history: Message[] = [...historyBefore(Math.max(step, 0)), { id: 'user', role: 'user', content, about }];
  const collect = async () => {
    for await (const event of classDemoClient.stream(history, new AbortController().signal, undefined, planner,
    )) events.push(event);
  };
  const collecting = collect();
  await vi.runAllTimersAsync();
  await collecting;
  return events;
}

const replyText = (events: ChatEvent[]) => events.flatMap((event) => event.type === 'text' ? [event.text] : []).join('');

it('starts empty and seeds a completed first-year walkthrough with a compatible pair', () => {
  expect(classDemoProfile.class_year).toBe('Incoming Student');
  expect(createClassDemo(false)).toMatchObject({ entries: [], messages: [] });

  const finished = createClassDemo(true);
  const turns = groupIntoTurns(finished.messages);
  expect(turns).toHaveLength(6);
  expect(turns[2].user.about?.code).toBe('MATH 103');
  expect(turns[3].assistant?.content).toContain('on Mon, Wed');
  const week = weekOf(finished.entries, finished.term);
  expect(week.flatMap((entry) => conflictsFor(entry, week))).toEqual([]);
  expect(week.map(({ course, section }) => [course.code, section])).toEqual([
    ['MATH 103', 'A'], ['POL 101', 'B'], ['ENG 101', 'C'], ['ECON 104', 'B'],
  ]);
  expect(finished.entries.find(({ slot }) => slot === 'alternative')?.course.code).toBe('POL 103');
});

it('asks for interests, shows targeted courses, and explains the math behind voting with catalog tags', async () => {
  const start = await run(classDemoPrompts[0]);
  expect(start[0]).toMatchObject({ type: 'tool', name: 'lookup_term' });
  expect(start[1]).toMatchObject({ type: 'tool', name: 'search_knowledge' });
  expect(replyText(start)).toContain('What did you enjoy');
  const options = (await run(classDemoPrompts[1])).find((event) => event.type === 'courses');
  expect(options?.courses.map(({ code }) => code)).toEqual(['MATH 103', 'POL 101', 'POL 103']);
  const math = options!.courses[0];
  const detail = await run("What's this course about? Does it count toward anything?", undefined, math, 2);
  expect(detail).toContainEqual({ type: 'course_card', courses: [math] });
  expect(replyText(detail)).toContain('voting power');
  expect(replyText(detail)).toContain('[**Mathematical Ideas**](#course?code=MATH+103&term=Spring+2027)');
  expect(detail.filter(({ type }) => type === 'text').length).toBeGreaterThan(4);
  expect(detail.map(({ type }) => type).indexOf('text')).toBeLessThan(detail.findIndex(({ type }) => type === 'course_card'));
  expect(math.curriculum).toEqual(['Formal Science', 'Quantitative Reasoning']);
});

it('compares sections without editing, then changes the saved section or adds a compatible pair', async () => {
  const { entries, term } = createClassDemo(true);
  const conflictingPlan: PlannerSnapshot = {
    revision: 4, open: true, term,
    entries: entries.map((entry) => entry.course.code === 'POL 101' ? { ...entry, section: 'A' } : entry),
  };

  const compared = await run(classDemoPrompts[3], conflictingPlan);
  expect(compared.find(isPlannerEvent)).toBeUndefined();
  expect(replyText(compared)).toContain('POL 101 section B');
  const checks = compared.filter((event) => event.type === 'tool' && event.name === 'check_schedule');
  expect(checks).toHaveLength(2);

  const fixed = await run(classDemoPrompts[4], conflictingPlan);
  expect(fixed).toContainEqual(expect.objectContaining({ type: 'tool', name: 'choose_plan_section' }));
  expect(fixed.find(isPlannerEvent)?.planner).toMatchObject({ revision: 5, entries });
  expect(fixed.find(isPlannerEvent)?.planner.entries.find(({ course }) => course.code === 'POL 101')?.section).toBe('B');

  const fromEmpty = await run(classDemoPrompts[4]);
  expect(fromEmpty).toContainEqual(expect.objectContaining({ type: 'tool', name: 'add_to_plan' }));
  expect(fromEmpty.filter(isPlannerEvent).at(-1)?.planner.entries.map(({ course, section }) => [course.code, section])).toEqual([
    ['MATH 103', 'A'], ['POL 101', 'B'],
  ]);
});

it('advances paste only after each completed answer and recognizes the attached math question', () => {
  const turns = groupIntoTurns(createClassDemo(true).messages);
  const [find, interests, explain, compare, fit, fill] = turns;

  expect(nextClassDemoPrompt([], null)).toBe(classDemoPrompts[0]);
  expect(nextClassDemoPrompt([{ user: find.user }], null)).toBe(classDemoPrompts[0]);
  expect(nextClassDemoPrompt([find], null)).toBe(classDemoPrompts[1]);
  expect(nextClassDemoPrompt([find, interests], null)).toBe(classDemoPrompts[2]);
  expect(nextClassDemoPrompt([find, interests], explain.user.about ?? null)).toBe(explain.user.content);
  expect(nextClassDemoPrompt([find, interests, explain], null)).toBe(classDemoPrompts[3]);
  expect(nextClassDemoPrompt([find, interests, explain, compare], null)).toBe(classDemoPrompts[4]);
  expect(nextClassDemoPrompt([...turns.slice(0, 4), { user: fit.user }], null)).toBe(classDemoPrompts[4]);
  expect(nextClassDemoPrompt(turns.slice(0, 5), null)).toBe(classDemoPrompts[5]);
  expect(nextClassDemoPrompt([...turns.slice(0, 5), { user: fill.user }], null)).toBe(classDemoPrompts[5]);
  expect(nextClassDemoPrompt(turns, null)).toBeUndefined();
});

it('fills the semester with one course for each open first-year requirement, around the fixed pair', async () => {
  const { entries, term } = createClassDemo(true);
  const pair: PlannerSnapshot = {
    revision: 5, open: true, term,
    entries: entries.filter(({ course }) => !['ENG 101', 'ECON 104'].includes(course.code)),
  };

  const filled = await run(classDemoPrompts[5], pair);
  const tools = filled.flatMap((event) => event.type === 'tool' ? [event.name] : []);
  expect(tools).toEqual(['get_plan', 'search_knowledge', 'search_courses', 'search_courses', 'check_schedule', 'show_courses', 'add_to_plan', 'add_to_plan']);
  const plan = filled.filter(isPlannerEvent).at(-1)!.planner;
  const week = weekOf(plan.entries, term);
  expect(week.map(({ course, section }) => [course.code, section])).toEqual([
    ['MATH 103', 'A'], ['POL 101', 'B'], ['ENG 101', 'C'], ['ECON 104', 'B'],
  ]);
  expect(week.flatMap((entry) => conflictsFor(entry, week))).toEqual([]);
  expect(replyText(filled)).toContain('First-Year Writing');
  expect(replyText(filled)).toContain('**4 courses**');
  expect(replyText(filled)).toContain('right after American Government');
});

it('answers each step in order whatever is typed, so typos on stage still get the prepared reply', async () => {
  const typo = await run('im new hre wat shud i tak', undefined, undefined, 0);
  expect(replyText(typo)).toContain('What did you enjoy');
  const offScript = await run('poli sci maybe? i was good at math', undefined, undefined, 1);
  expect(offScript.find((event) => event.type === 'courses')?.courses.map(({ code }) => code)).toEqual(['MATH 103', 'POL 101', 'POL 103']);
  const vague = await run('what is that one about', undefined, undefined, 2);
  expect(replyText(vague)).toContain('voting power');

  const done = await run('anything else?', undefined, undefined, classDemoPrompts.length);
  expect(done.find(isPlannerEvent)).toBeUndefined();
  expect(replyText(done)).toContain('Summarize');
});

it('repeats a step whose answer was stopped instead of skipping ahead', () => {
  const turns = groupIntoTurns(createClassDemo(true).messages).slice(0, 2);
  const stopped = { ...turns[1], assistant: { ...turns[1].assistant!, activity: { ...turns[1].assistant!.activity!, outcome: 'stopped' as const } } };
  expect(nextClassDemoPrompt([turns[0], stopped], null)).toBe(classDemoPrompts[1]);
});
