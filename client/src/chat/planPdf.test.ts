import { describe, expect, it } from 'vitest';
import { previewPlan } from './coursePreview';
import type { PlanEntry } from './plan';
import { buildPlanPdf, calendarHours, planPdfFilename } from './planPdf';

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
