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
