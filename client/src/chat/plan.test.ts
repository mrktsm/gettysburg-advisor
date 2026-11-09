import { describe, expect, it } from 'vitest';
import { previewPlan } from './coursePreview';
import { addCoursesToPlan, byTermDate, describeAddition, moveToSlot, outcomeOf, slotForNew, WEEK_SIZE, weekOf, type PlanEntry } from './plan';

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

  it('adds an alternative to the week even past a usual load', () => {
    const full = [cs216, econ103, math211, es196].map((course) => entry(course, 'week'));
    const plan = [...full, entry(psych101, 'alternative')];
    expect(slotForNew(full, fall)).toBe('alternative');
    expect(weekOf(moveToSlot(plan, psych101.id, 'week'), fall).map((item) => item.course.id)).toEqual([cs216, econ103, math211, es196, psych101].map((course) => course.id));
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

describe('adding courses the student asked for', () => {
  const [spring221, springPsych] = previewPlan.filter((item) => item.course.term === 'Spring 2027').map((item) => item.course);
  const codes = (plan: PlanEntry[]) => plan.map((item) => `${item.course.code}:${item.slot}`);

  it('adds one course, or several, in the order given', () => {
    expect(codes(addCoursesToPlan([], [cs216]).plan)).toEqual(['CS 216:week']);
    expect(codes(addCoursesToPlan([], [cs216, econ103, math211]).plan)).toEqual(['CS 216:week', 'ECON 103:week', 'MATH 211:week']);
  });

  it('fills the week first, then makes the rest alternatives', () => {
    const { plan, added } = addCoursesToPlan([], [cs216, econ103, math211, es196, psych101]);
    expect(weekOf(plan, fall)).toHaveLength(WEEK_SIZE);
    expect(added.map((item) => item.slot)).toEqual(['week', 'week', 'week', 'week', 'alternative']);
  });

  it('counts each term on its own', () => {
    const { plan } = addCoursesToPlan([], [cs216, econ103, math211, es196, spring221]);
    expect(weekOf(plan, fall)).toHaveLength(4);
    expect(weekOf(plan, spring221.term).map((item) => item.course.code)).toEqual(['CS 221']);
  });

  it('leaves a course that is already in the plan alone, so asking twice changes nothing', () => {
    const first = addCoursesToPlan([], [cs216, econ103]);
    const again = addCoursesToPlan(first.plan, [econ103, math211]);
    expect(codes(again.plan)).toEqual(['CS 216:week', 'ECON 103:week', 'MATH 211:week']);
    expect(again.already.map((item) => item.course.code)).toEqual(['ECON 103']);
    const same = addCoursesToPlan(first.plan, [cs216, econ103]);
    expect(same.plan).toBe(first.plan);
    expect(same.added).toEqual([]);
  });

  it('ignores a course named twice in one request', () => {
    const { plan, already } = addCoursesToPlan([], [cs216, cs216]);
    expect(plan).toHaveLength(1);
    expect(already.map((item) => item.course.code)).toEqual(['CS 216']);
  });

  it('does not change the plan it was given', () => {
    const start: PlanEntry[] = [entry(cs216, 'week')];
    addCoursesToPlan(start, [econ103]);
    expect(start).toHaveLength(1);
  });

  it('picks the section that fits around the week when there is one', () => {
    const { added, overlaps } = addCoursesToPlan([], [spring221, springPsych]);
    expect(overlaps).toEqual([]);
    // Section D is the one that meets with CS 221.
    expect(added[1].section).not.toBe('D');
  });

  it('reports a course whose only section meets at the same time as one on the week', () => {
    const onlyD = { ...springPsych, sections: springPsych.sections.filter((section) => section.name === 'D') };
    const { overlaps } = addCoursesToPlan([], [spring221, onlyD]);
    expect(overlaps).toEqual([{ course: onlyD, with: 'CS 221' }]);
  });

  it('describes what happened in a sentence or two', () => {
    expect(describeAddition(addCoursesToPlan([], [cs216]))).toBe('CS 216 added to your plan.');
    expect(describeAddition(addCoursesToPlan([], [cs216, econ103]))).toBe('CS 216 and ECON 103 added to your plan.');
    expect(describeAddition(addCoursesToPlan([], [cs216, econ103, math211]))).toBe('CS 216, ECON 103 and MATH 211 added to your plan.');
    const full = addCoursesToPlan([], [cs216, econ103, math211, es196]).plan;
    expect(describeAddition(addCoursesToPlan(full, [psych101]))).toBe('PSYCH 101 added as an alternative. Your week is full.');
    expect(describeAddition(addCoursesToPlan(full, [cs216]))).toBe('CS 216 was already in your plan.');
    const onlyD = { ...springPsych, sections: springPsych.sections.filter((section) => section.name === 'D') };
    expect(describeAddition(addCoursesToPlan([], [spring221, onlyD]))).toBe('CS 221 and PSYCH 101 added to your plan. PSYCH 101 overlaps CS 221.');
  });
});

describe('a course is taken once, so it is not added for a second semester', () => {
  // The same course, offered again the next semester, has the same id.
  const cs216Spring = { ...cs216, term: 'Spring 2027' };

  it('keeps a course planned for Fall out of Spring', () => {
    const start: PlanEntry[] = [entry(cs216, 'week')];
    const result = addCoursesToPlan(start, [cs216Spring, econ103]);
    expect(result.plan.map((item) => `${item.course.code}:${item.course.term}`)).toEqual(['CS 216:Fall 2026', 'ECON 103:Fall 2026']);
    expect(result.already).toEqual([{ course: cs216Spring, planned: 'Fall 2026' }]);
  });

  it('says why, naming the semester it is planned for', () => {
    const result = addCoursesToPlan([entry(cs216, 'week')], [cs216Spring]);
    expect(describeAddition(result)).toBe('CS 216 is already in your plan for Fall 2026, so it was not added for Spring 2027.');
  });

  it('reports what went in and what did not, for the note under the reply', () => {
    const result = addCoursesToPlan([entry(cs216, 'week')], [cs216Spring, econ103, cs216]);
    expect(outcomeOf(result)).toEqual({
      added: ['ECON 103'],
      // Named twice, but reported once.
      notAdded: ['CS 216 is already in your plan for Fall 2026, so it was not added for Spring 2027.'],
    });
  });
});
