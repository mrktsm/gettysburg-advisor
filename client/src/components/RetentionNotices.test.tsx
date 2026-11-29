// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CoursePanelContext, type CoursePanelState } from '../chat/coursePanel';
import { RetentionNotices } from './RetentionNotices';
import type { RetentionStatus } from '../session/tabState';

afterEach(cleanup);
const retryPlan = vi.fn();
const retryChat = vi.fn();
function tree(chatStatus: RetentionStatus, planStatus: RetentionStatus) {
  const state: CoursePanelState = {
    openId: null, saved: [], plan: [], planOpen: false, planTerm: null, planOutcomes: {},
    open: vi.fn(), close: vi.fn(), toggleSave: vi.fn(), togglePlan: vi.fn(), removeFromPlan: vi.fn(),
    chooseSection: vi.fn(), moveInPlan: vi.fn(), showPlanTerm: vi.fn(), setCourseSlot: vi.fn(),
    retentionStatus: planStatus, retrySave: retryPlan,
  };
  return <CoursePanelContext.Provider value={state}><RetentionNotices chatStatus={chatStatus} onRetryChat={retryChat} /></CoursePanelContext.Provider>;
}

it('shows a persistent notice for trimmed history', () => {
  render(tree('trimmed', 'saved'));
  expect(screen.getByRole('status').textContent).toContain('Only recent messages are saved');
});

it('shows distinct chat/plan failure notices, supports local retries, and clears on recovery', () => {
  const view = render(tree('failed', 'failed'));
  expect(screen.getByRole('status').textContent).toContain('refreshing may lose recent messages');
  expect(screen.getByRole('status').textContent).toContain('Refreshing may restore an older plan');
  fireEvent.click(screen.getByRole('button', { name: 'Retry saving conversation' }));
  fireEvent.click(screen.getByRole('button', { name: 'Retry saving plan' }));
  expect(retryChat).toHaveBeenCalledOnce();
  expect(retryPlan).toHaveBeenCalledOnce();
  view.rerender(tree('saved', 'saved'));
  expect(screen.queryByRole('status')).toBeNull();
});
