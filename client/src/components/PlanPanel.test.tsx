// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CoursePanelContext } from '../chat/coursePanel';
import { previewPlan } from '../chat/coursePreview';
import { PlanPanel } from './PlanPanel';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('makes the grip a button with one short tooltip and a keyboard-accessible move action', () => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const moveInPlan = vi.fn();
  render(<CoursePanelContext.Provider value={{
    openId: null, saved: previewPlan.map((entry) => entry.course.id), plan: previewPlan, planOpen: true, planTerm: 'Fall 2026',
    planOutcomes: {}, setCourseSlot: vi.fn(),
    showPlanTerm: vi.fn(), open: vi.fn(), close: vi.fn(), toggleSave: vi.fn(), togglePlan: vi.fn(),
    removeFromPlan: vi.fn(), chooseSection: vi.fn(), moveInPlan,
  }}><PlanPanel layout="side" onClose={vi.fn()} /></CoursePanelContext.Provider>);
  const grip = screen.getByRole('button', { name: 'Move CS 216 to alternatives' });
  fireEvent.focus(grip);
  act(() => vi.advanceTimersByTime(200));
  expect(screen.getByRole('tooltip').textContent).toBe('Drag to move');
  fireEvent.click(grip);
  expect(moveInPlan).toHaveBeenCalledWith('cs216', 'alternative');
});
