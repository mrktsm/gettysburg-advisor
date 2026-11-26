import { describe, expect, it } from 'vitest';
import type { ProgramProgress } from '../session/degreeProgress';
import { previewPlan } from './coursePreview';
import type { PlanEntry } from './plan';
import { buildPdfProgress, buildPlanPdf, calendarHours, planPdfFilename, type PdfProgramProgress } from './planPdf';

const now = new Date('2026-11-08T12:00:00Z');

describe('buildPlanPdf', () => {
  const plan = buildPlanPdf(previewPlan, { studentName: '  Ada  ', now });

  it('makes a page per semester, in date order', () => {
    expect(plan.terms.map((term) => term.term)).toEqual(['Fall 2026', 'Spring 2027']);
    // Even when the plan was added to out of order.
    const reversed = buildPlanPdf([...previewPlan].reverse(), { now });
    expect(reversed.terms.map((term) => term.term)).toEqual(['Fall 2026', 'Spring 2027']);
  });

  it('separates the courses being taken from the alternatives', () => {
    const fall = plan.terms[0];
    const slotOf = (id: string) => previewPlan.find((entry) => entry.course.id === id)?.slot;
    expect(fall.taking.length).toBeGreaterThan(0);
    expect(fall.taking.every((course) => slotOf(course.id) === 'week')).toBe(true);
    expect(fall.alternatives.every((course) => slotOf(course.id) === 'alternative')).toBe(true);
    expect(fall.taking.length + fall.alternatives.length).toBe(previewPlan.filter((entry) => entry.course.term === 'Fall 2026').length);
  });

  it('colors only the courses on the week', () => {
    const fall = plan.terms[0];
    expect(fall.taking.every((course) => course.color)).toBe(true);
    expect(fall.alternatives.every((course) => course.color === undefined)).toBe(true);
    expect(new Set(fall.taking.map((course) => course.color?.bar)).size).toBe(fall.taking.length);
  });

  it('counts credits from the week only', () => {
    const fall = plan.terms[0];
    expect(fall.credits).toBe(fall.taking.reduce((sum, course) => sum + course.credits, 0));
  });

  it('puts the week on the calendar and never an alternative', () => {
    const fall = plan.terms[0];
    const onCalendar = new Set(fall.days.flat().map((block) => block.entry.course.id));
    expect(onCalendar).toEqual(new Set(fall.taking.map((course) => course.id)));
  });

  it('carries the section details and the student name and date', () => {
    const [first] = plan.terms[0].taking;
    expect(first.section?.meetings.length).toBeGreaterThan(0);
    expect(first.section?.instructor).toBeTruthy();
    expect(plan.studentName).toBe('Ada');
    expect(plan.generatedOn).toBe('2026-11-08');
  });

  it('reports a course with no sections without failing', () => {
    const bare: PlanEntry = { course: { ...previewPlan[0].course, id: 'bare', sections: [] }, section: '', slot: 'week' };
    const [term] = buildPlanPdf([bare], { now }).terms;
    expect(term.taking[0].section).toBeNull();
  });

  it('has no pages for an empty plan', () => {
    expect(buildPlanPdf([], { now }).terms).toEqual([]);
  });
});

describe('buildPlanPdf — "Your week" upgrades a not-met Gettysburg Curriculum line to "to be met"', () => {
  it('upgrades a not_met curriculum line when a course on the week carries a matching tag', () => {
    const entry: PlanEntry = {
      course: { ...previewPlan[0].course, id: 'qr-course', curriculum: ['Quantitative Reasoning'] },
      section: previewPlan[0].section, slot: 'week',
    };
    const progress: PdfProgramProgress[] = [
      {
        title: 'Gettysburg Curriculum', available: true, lines: [
          { name: 'Quantitative Reasoning', status: 'not_met', satisfyingCount: 0, minCount: 1 },
          { name: 'Natural Science', status: 'not_met', satisfyingCount: 0, minCount: 1 },
        ],
      },
    ];
    const result = buildPlanPdf([entry], { now, progress });
    const [curriculum] = result.progress;
    expect(curriculum.lines.find((line) => line.name === 'Quantitative Reasoning')?.status).toBe('in_progress');
    expect(curriculum.lines.find((line) => line.name === 'Natural Science')?.status).toBe('not_met');
  });

  it('never touches a major/minor line, even with a matching tag/name coincidence', () => {
    const entry: PlanEntry = {
      course: { ...previewPlan[0].course, id: 'core-course', curriculum: ['Core courses'] },
      section: previewPlan[0].section, slot: 'week',
    };
    const progress: PdfProgramProgress[] = [
      { title: 'Computer Science - BS', available: true, lines: [{ name: 'Core courses', status: 'not_met', satisfyingCount: 0, minCount: 2 }] },
    ];
    const result = buildPlanPdf([entry], { now, progress });
    expect(result.progress[0].lines[0].status).toBe('not_met');
  });

  it('leaves an already-met curriculum line alone', () => {
    const progress: PdfProgramProgress[] = [
      { title: 'Gettysburg Curriculum', available: true, lines: [{ name: 'Humanities', status: 'met', satisfyingCount: 1, minCount: 1 }] },
    ];
    const result = buildPlanPdf([], { now, progress });
    expect(result.progress[0].lines[0].status).toBe('met');
  });

  it('does not upgrade a line with no matching course on the week', () => {
    const progress: PdfProgramProgress[] = [
      { title: 'Gettysburg Curriculum', available: true, lines: [{ name: 'Quantitative Reasoning', status: 'not_met', satisfyingCount: 0, minCount: 1 }] },
    ];
    const result = buildPlanPdf([], { now, progress });
    expect(result.progress[0].lines[0].status).toBe('not_met');
  });
});

describe('calendarHours', () => {
  it('shows the usual day when there are no classes, and never fewer than six hours', () => {
    const empty = calendarHours([[], [], [], [], []]);
    expect(empty.firstHour).toBe(8);
    expect(empty.lastHour - empty.firstHour).toBeGreaterThanOrEqual(6);
  });
});

describe('planPdfFilename', () => {
  it('is dated', () => {
    expect(planPdfFilename('2026-11-08')).toBe('course-plan-2026-11-08.pdf');
  });
});

function program(overrides: Partial<ProgramProgress> = {}): ProgramProgress {
  return {
    program: 'Computer Science - BS', programStatus: 'declared', available: true,
    programId: 'computer-science-bs', title: 'Computer Science - BS',
    lines: [
      { requirement_line_id: 'l1', requirement_name: 'Core courses', status: 'met', satisfying_courses: ['CS 111', 'CS 216'], min_count: 2, term: null, resolution_kind: 'courses', all_courses: null },
    ],
    ...overrides,
  };
}

describe('buildPdfProgress (FR-37)', () => {
  it('always includes the curriculum, regardless of its programStatus', () => {
    const result = buildPdfProgress([program({ title: 'Gettysburg Curriculum' })], [], []);
    expect(result.map((p) => p.title)).toEqual(['Gettysburg Curriculum']);
  });

  it('includes a declared major/minor but drops an intended one', () => {
    const declared = program({ title: 'Computer Science - BS', programStatus: 'declared' });
    const intended = program({ title: 'Biology - BA', programStatus: 'intended' });
    const result = buildPdfProgress([], [declared, intended], []);
    expect(result.map((p) => p.title)).toEqual(['Computer Science - BS']);
  });

  it('keeps curriculum, then majors, then minors, in that order', () => {
    const curriculum = program({ title: 'Gettysburg Curriculum' });
    const major = program({ title: 'Computer Science - BS' });
    const minor = program({ title: 'Mathematics-M' });
    const result = buildPdfProgress([curriculum], [major], [minor]);
    expect(result.map((p) => p.title)).toEqual(['Gettysburg Curriculum', 'Computer Science - BS', 'Mathematics-M']);
  });

  it('maps each requirement line down to name/status/counts', () => {
    const [result] = buildPdfProgress([program()], [], []);
    expect(result.lines).toEqual([{ name: 'Core courses', status: 'met', satisfyingCount: 2, minCount: 2 }]);
  });

  it('carries available through unchanged, for a declared program with no authored checklist', () => {
    const [result] = buildPdfProgress([], [program({ available: false, lines: [] })], []);
    expect(result.available).toBe(false);
    expect(result.lines).toEqual([]);
  });
});
