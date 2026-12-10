// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoursePanelContext, type CoursePanelState } from '../chat/coursePanel';
import { ConversationTurn } from './ConversationTurn';
import type { Turn } from '../types';
import type { CourseCardData } from '../types/course';

beforeEach(() => {
  // StreamedText reveals text a few words at a time via requestAnimationFrame unless
  // reduced-motion is on — these tests want the full text present synchronously.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)', media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});
afterEach(cleanup);

const mockPanel: CoursePanelState = {
  openId: null, plan: [], planOpen: false, planTerm: null, planOutcomes: {},
  showPlanTerm: () => {}, open: () => {}, close: () => {}, setCourseSlot: () => {}, togglePlan: () => {},
  removeFromPlan: () => {}, chooseSection: () => {}, moveInPlan: () => {},
};

function card(code: string): CourseCardData {
  return {
    id: code, code, title: `${code} title`, term: 'Fall 2026', credits: 1,
    summary: '', description: '', prerequisites: '', sections: [], eligible: true,
  };
}

function turn(userId: string, assistantId: string, courses: CourseCardData[]): Turn {
  return {
    user: { id: userId, role: 'user', content: 'Suggest some courses' },
    assistant: { id: assistantId, role: 'assistant', content: '', parts: [{ type: 'courses', courses }] },
  };
}

describe('ConversationTurn course-card aggregation (FR-45)', () => {
  it('renders the full running list only at the latest "courses" part, nothing at an earlier one', () => {
    const firstBatch = [card('CS 1'), card('CS 2')];
    const secondBatch = [card('CS 3'), card('CS 4')];
    const allRecommendedCourses = [...firstBatch, ...secondBatch];
    const latestCourseCardKey = 'reply-2:0';

    render(
      <CoursePanelContext.Provider value={mockPanel}>
        <ConversationTurn
          turn={turn('u1', 'reply-1', firstBatch)}
          isLast={false}
          onAsk={() => {}}
          onEdit={() => {}}
          isStreaming={false}
          latestCourseCardKey={latestCourseCardKey}
          allRecommendedCourses={allRecommendedCourses}
        />
        <ConversationTurn
          turn={turn('u2', 'reply-2', secondBatch)}
          isLast={true}
          onAsk={() => {}}
          onEdit={() => {}}
          isStreaming={false}
          latestCourseCardKey={latestCourseCardKey}
          allRecommendedCourses={allRecommendedCourses}
        />
      </CoursePanelContext.Provider>,
    );

    expect(screen.getAllByRole('list')).toHaveLength(1);
    // All four cards appear, but only once each — the earlier turn's own (now-superseded)
    // render contributed nothing; the latest turn's render carries the full aggregate.
    for (const course of allRecommendedCourses) {
      expect(screen.getAllByText(`${course.code} title`)).toHaveLength(1);
    }
    // Exactly one "Suggest more courses" control exists, from the single rendered list.
    expect(screen.getAllByRole('button', { name: /Suggest more courses/ })).toHaveLength(1);
  });
});

describe('ConversationTurn silent asks (e.g. the My Profile panel\'s close-triggered nudge)', () => {
  it('shows the user bubble for an ordinary typed message', () => {
    render(
      <CoursePanelContext.Provider value={mockPanel}>
        <ConversationTurn
          turn={{ user: { id: 'u1', role: 'user', content: 'Suggest some courses' } }}
          isLast={true}
          onAsk={() => {}}
          onEdit={() => {}}
          isStreaming={false}
          latestCourseCardKey={null}
          allRecommendedCourses={[]}
        />
      </CoursePanelContext.Provider>,
    );
    expect(screen.getByText('Suggest some courses')).toBeTruthy();
  });

  it('hides the user bubble for a silent ask, while the advisor\'s own reply text still shows', () => {
    render(
      <CoursePanelContext.Provider value={mockPanel}>
        <ConversationTurn
          turn={{
            user: { id: 'u1', role: 'user', content: '(I just updated my profile in the My Profile panel.)', silent: true },
            assistant: { id: 'a1', role: 'assistant', content: '', parts: [{ type: 'text', text: 'Here are a few more.' }] },
          }}
          isLast={true}
          onAsk={() => {}}
          onEdit={() => {}}
          isStreaming={false}
          latestCourseCardKey={null}
          allRecommendedCourses={[]}
        />
      </CoursePanelContext.Provider>,
    );
    expect(screen.queryByText('(I just updated my profile in the My Profile panel.)')).toBeNull();
    expect(document.body.textContent).toContain('Here are a few more.');
  });
});
