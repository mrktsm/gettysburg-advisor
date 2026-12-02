// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { ActivityTrace } from '../types';
import { ActivityTree } from './ActivityTree';

afterEach(cleanup);
const trace: ActivityTrace = { startedAt: 1, steps: [
  { id: 'read', name: 'get_plan', arguments: {}, status: 'done' },
  { id: 'move', name: 'move_in_plan', arguments: { course_id: '001908-CS 221-Spring 2027', slot: 'alternative' }, status: 'running' },
] };

it('opens live actions and collapses completed actions without claiming unconfirmed edits', () => {
  const { rerender } = render(<ActivityTree trace={trace} isRunning />);
  expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('Moving to alternatives')).toBeTruthy();
  const done: ActivityTrace = { ...trace, outcome: 'done', steps: trace.steps.map(step => ({ ...step, status: 'done' })) };
  rerender(<ActivityTree trace={done} isRunning={false} />);
  expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText(/Updated your plan/)).toBeNull();
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByText('Move CS 221 to alternatives')).toBeTruthy();
  expect(screen.queryByText(/001908/)).toBeNull();
});

it('uses applied receipts and respects the student’s disclosure choice after completion', () => {
  const { rerender } = render(<ActivityTree trace={trace} isRunning />);
  fireEvent.click(screen.getByRole('button'));
  fireEvent.click(screen.getByRole('button'));
  const done: ActivityTrace = { ...trace, outcome: 'done', steps: trace.steps.map(step => ({ ...step, status: 'done', ...(step.id === 'move' && { result: 'CS 221 · Spring 2027 moved to alternatives.' }) })) };
  rerender(<ActivityTree trace={done} isRunning={false} />);
  expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button').textContent).toBe('Updated your plan · 1 change');
  expect(screen.getByText('CS 221 moved to alternatives')).toBeTruthy();
});

it('reports failed and stopped turns even when the last tool already finished', () => {
  const done: ActivityTrace = { ...trace, outcome: 'error', steps: trace.steps.map(step => ({ ...step, status: 'done' })) };
  const { rerender } = render(<ActivityTree trace={done} isRunning={false} />);
  expect(screen.getByRole('button').textContent).toBe('Didn’t finish');
  rerender(<ActivityTree trace={{ ...done, outcome: 'stopped' }} isRunning={false} />);
  expect(screen.getByRole('button').textContent).toBe('Stopped');
});

it('collapses a run of the same lookup into one row but keeps each change on its own row', () => {
  const search = (id: string) => ({ id, name: 'search_courses', arguments: {}, status: 'done' as const });
  const lookup = (id: string, code: string) => ({ id, name: 'lookup_course', arguments: { code }, status: 'done' as const });
  const add = (id: string, code: string, where: string) => ({ id, name: 'add_to_plan', arguments: { code }, status: 'done' as const, result: `${code} added to ${where} · Fall 2026 · Section A.` });
  const busy: ActivityTrace = { startedAt: 1, outcome: 'done', steps: [
    search('s1'), search('s2'), search('s3'),
    lookup('l1', 'ECON 103'), lookup('l2', 'PHIL 101'),
    add('a1', 'ECON 103', 'your week'), add('a2', 'PHIL 101', 'alternatives'),
  ] };
  render(<ActivityTree trace={busy} isRunning={false} />);
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getAllByRole('listitem')).toHaveLength(4);
  expect(screen.getByText('Searched courses')).toBeTruthy();
  expect(screen.getByText('Looked up ECON 103, PHIL 101')).toBeTruthy();
  expect(screen.getByText('ECON 103 added to your week · Section A')).toBeTruthy();
  expect(screen.getByText('PHIL 101 added to alternatives · Section A')).toBeTruthy();
  expect(screen.getByRole('button').textContent).toBe('Updated your plan · 2 changes');
});

it('keeps a repeating lookup on one row while the next one runs, so rows do not pop in and out', () => {
  const live: ActivityTrace = { startedAt: 1, steps: [
    { id: 'p', name: 'get_plan', arguments: {}, status: 'done' },
    { id: 's1', name: 'search_courses', arguments: {}, status: 'done' },
    { id: 's2', name: 'search_courses', arguments: {}, status: 'running' },
  ] };
  render(<ActivityTree trace={live} isRunning />);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
});

it('leaves nothing behind once a reply whose only step read the plan has finished', () => {
  const read: ActivityTrace = { startedAt: 1, steps: [{ id: 'read', name: 'get_plan', arguments: {}, status: 'running' }] };
  const { container, rerender } = render(<ActivityTree trace={read} isRunning />);
  expect(screen.getByText('Updating your plan')).toBeTruthy();
  const done: ActivityTrace = { ...read, outcome: 'done', steps: [{ ...read.steps[0], status: 'done' }] };
  rerender(<ActivityTree trace={done} isRunning={false} />);
  expect(container.innerHTML).toBe('');
});

it('keeps the collapsed dropdown for a finished reply that looked into several things without changing the plan', () => {
  const busy: ActivityTrace = { startedAt: 1, outcome: 'done', steps: [
    { id: 'p', name: 'get_plan', arguments: {}, status: 'done' },
    { id: 's', name: 'search_courses', arguments: {}, status: 'done' },
    { id: 'l', name: 'lookup_course', arguments: { code: 'CS 216' }, status: 'done' },
  ] };
  render(<ActivityTree trace={busy} isRunning={false} />);
  expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
});

it('shows distinct course searches and section checks without folding them together', () => {
  const one = { code: 'MATH 103', section: 'A' };
  const government = (section: string) => ({ code: 'POL 101', section });
  const discovery: ActivityTrace = { startedAt: 1, steps: [
    { id: 'math', name: 'search_courses', arguments: { subject: 'MATH' }, status: 'done' },
    { id: 'politics', name: 'search_courses', arguments: { subject: 'POL' }, status: 'running' },
  ] };
  const { rerender } = render(<ActivityTree trace={discovery} isRunning />);
  expect(screen.getByRole('button').textContent).toBe('Checking the catalog');
  expect(screen.getByText('Searched MATH courses')).toBeTruthy();
  expect(screen.getByText('Searching POL courses')).toBeTruthy();

  const comparison: ActivityTrace = { startedAt: 1, steps: [
    { id: 'a', name: 'check_schedule', arguments: { sections: [one, government('A')] }, status: 'done' },
    { id: 'b', name: 'check_schedule', arguments: { sections: [one, government('B')] }, status: 'running' },
  ] };
  rerender(<ActivityTree trace={comparison} isRunning />);
  expect(screen.getByRole('button').textContent).toBe('Checking your schedule');
  expect(screen.getByText('Checked MATH 103 A + POL 101 A')).toBeTruthy();
  expect(screen.getByText('Checking MATH 103 A + POL 101 B')).toBeTruthy();
});
