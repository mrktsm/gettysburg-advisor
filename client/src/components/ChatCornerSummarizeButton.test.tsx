// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoursePanelProvider } from './CourseDetailsPanel';
import { ChatCornerSummarizeButton } from './PlanPdfButton';
import { PlanButton } from './PlanPanel';

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
  // `PlanPanel` measures itself with a `ResizeObserver` once actually open — jsdom has no real one.
  class FakeResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

function Harness() {
  return (
    <CoursePanelProvider onAttach={() => {}} onFocusComposer={() => {}} closeKey={0}>
      {() => (
        <>
          <PlanButton />
          <ChatCornerSummarizeButton />
        </>
      )}
    </CoursePanelProvider>
  );
}

describe('ChatCornerSummarizeButton', () => {
  it('shows the corner Summarize button while "Your plan" is closed', () => {
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Summarize' })).toBeTruthy();
  });

  it('hides once "Your plan" opens, since its own header already has this button', () => {
    render(<Harness />);
    act(() => screen.getByRole('button', { name: /Your plan/ }).click());
    expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
  });

  it('shows again once "Your plan" closes', () => {
    render(<Harness />);
    const planToggle = screen.getByRole('button', { name: /Your plan/ });
    act(() => planToggle.click());
    act(() => planToggle.click());
    expect(screen.getByRole('button', { name: 'Summarize' })).toBeTruthy();
  });
});
