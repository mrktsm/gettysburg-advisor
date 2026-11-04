import { describe, expect, it } from 'vitest';
import { previewPlan } from './coursePreview';
import { byTermDate, moveToSlot, slotForNew, WEEK_SIZE, weekOf, type PlanEntry } from './plan';

// Five sample Fall 2026 courses: four on the week, one alternative.
const [cs216, econ103, math211, es196, psych101] = previewPlan.filter((entry) => entry.course.term === 'Fall 2026').map((entry) => entry.course);
const fall = cs216.term;
const entry = (course: PlanEntry['course'], slot: PlanEntry['slot']): PlanEntry => ({ course, section: 'A', slot });

describe('the week and its alternatives', () => {
  it('fills the week first, then adds alternatives', () => {
    const plan = [entry(cs216, 'week'), entry(econ103, 'week'), entry(math211, 'week')];
    expect(slotForNew(plan, fall)).toBe('week');
    expect(slotForNew([...plan, entry(es196, 'week')], fall)).toBe('alternative');
    expect(WEEK_SIZE).toBe(4);
  });

  it('counts each term on its own', () => {
    const spring = { ...psych101, id: 'psych101-spring', term: 'Spring 2027' };
    const plan = [cs216, econ103, math211, es196].map((course) => entry(course, 'week'));
    expect(slotForNew(plan, spring.term)).toBe('week');
    expect(weekOf([...plan, entry(spring, 'week')], fall)).toHaveLength(4);
  });

  it('keeps alternatives off the week', () => {
    const plan = [entry(cs216, 'week'), entry(psych101, 'alternative')];
    expect(weekOf(plan, fall).map((item) => item.course.id)).toEqual([cs216.id]);
  });

  it('moves a course off the week without pulling an alternative on', () => {
    const plan = [entry(cs216, 'week'), entry(econ103, 'week'), entry(psych101, 'alternative')];
    const moved = moveToSlot(plan, cs216.id, 'alternative');
    expect(weekOf(moved, fall).map((item) => item.course.id)).toEqual([econ103.id]);
    expect(moved.find((item) => item.course.id === psych101.id)?.slot).toBe('alternative');
  });

  it('adds an alternative to the week only while there is room', () => {
    const full = [cs216, econ103, math211, es196].map((course) => entry(course, 'week'));
    const plan = [...full, entry(psych101, 'alternative')];
    expect(moveToSlot(plan, psych101.id, 'week')).toBe(plan);
    const roomy = moveToSlot(plan, es196.id, 'alternative');
    expect(weekOf(moveToSlot(roomy, psych101.id, 'week'), fall).map((item) => item.course.id)).toContain(psych101.id);
  });

  it('leaves the plan alone for an unknown course or the same slot', () => {
    const plan = [entry(cs216, 'week')];
    expect(moveToSlot(plan, 'nope', 'alternative')).toBe(plan);
    expect(moveToSlot(plan, cs216.id, 'week')).toBe(plan);
  });
});

describe('terms', () => {
  it('sorts by date, whatever order they were added in', () => {
    expect(['Spring 2027', 'Fall 2026', 'Summer 2027', 'Spring 2026'].sort(byTermDate)).toEqual(['Spring 2026', 'Fall 2026', 'Spring 2027', 'Summer 2027']);
  });

  it('reads the catalog spelling and puts unknown terms last', () => {
    expect(['Fall, 2026', 'Someday', 'Spring, 2026'].sort(byTermDate)).toEqual(['Spring, 2026', 'Fall, 2026', 'Someday']);
  });
});
