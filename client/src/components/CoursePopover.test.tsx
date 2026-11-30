// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CoursePopover } from './CoursePopover';
import { ActionTooltip } from './ActionTooltip';

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('focuses the details card without highlighting Close or opening its tooltip', () => {
  vi.useFakeTimers();
  const onClose = vi.fn();
  render(<CoursePopover labelledBy="course-title" onClose={onClose}>
    <h3 id="course-title">Data Structures</h3>
    <ActionTooltip label="Close details" aria-label="Close" onClick={onClose}>×</ActionTooltip>
  </CoursePopover>);
  act(() => vi.advanceTimersByTime(200));
  expect(document.activeElement).toBe(screen.getByRole('dialog'));
  expect(screen.queryByRole('tooltip')).toBeNull();
  const close = screen.getByRole('button', { name: 'Close' });
  fireEvent.focus(close);
  act(() => vi.advanceTimersByTime(200));
  expect(screen.getByRole('tooltip').textContent).toBe('Close details');
  fireEvent.click(close);
  expect(onClose).toHaveBeenCalledOnce();
});
