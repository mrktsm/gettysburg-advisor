// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoursePanelContext, type CoursePanelState } from '../chat/coursePanel';
import { PlanRemovedNote } from './PlanRemovedNote';

afterEach(cleanup);

function renderNote(planOpen: boolean) {
  const togglePlan = vi.fn();
  const mockPanel: CoursePanelState = {
    openId: null, saved: [], plan: [], planOpen, planTerm: null, planOutcomes: {},
    showPlanTerm: () => {}, open: () => {}, close: () => {}, toggleSave: () => {}, setCourseSlot: () => {}, togglePlan,
    removeFromPlan: () => {}, chooseSection: () => {}, moveInPlan: () => {},
  };
  render(
    <CoursePanelContext.Provider value={mockPanel}>
      <PlanRemovedNote courses={[{ id: 'cs216', code: 'CS 216' }, { id: 'econ103', code: 'ECON 103' }]} />
    </CoursePanelContext.Provider>,
  );
  return { togglePlan };
}

describe('PlanRemovedNote', () => {
  it('names every course taken off the plan', () => {
    renderNote(false);
    expect(screen.getByText('CS 216, ECON 103')).toBeTruthy();
  });

  it('offers to open the plan when it is not already open', () => {
    const { togglePlan } = renderNote(false);
    fireEvent.click(screen.getByText('View plan'));
    expect(togglePlan).toHaveBeenCalledOnce();
  });

  it('hides the "View plan" action once the plan is already open', () => {
    renderNote(true);
    expect(screen.queryByText('View plan')).toBeNull();
  });
});
