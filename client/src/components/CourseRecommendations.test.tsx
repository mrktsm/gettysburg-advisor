// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoursePanelContext, type CoursePanelState } from '../chat/coursePanel';
import { CourseRecommendations } from './CourseRecommendations';
import type { CourseCardData } from '../types/course';

afterEach(cleanup);

const mockPanel: CoursePanelState = {
  openId: null, saved: [], plan: [], planOpen: false, planTerm: null, planOutcomes: {},
  showPlanTerm: () => {}, open: () => {}, close: () => {}, toggleSave: () => {}, setCourseSlot: () => {}, togglePlan: () => {},
  removeFromPlan: () => {}, chooseSection: () => {}, moveInPlan: () => {},
};

function card(code: string): CourseCardData {
  return {
    id: code, code, title: `${code} title`, term: 'Fall 2026', credits: 1,
    summary: '', description: '', prerequisites: '', sections: [], eligible: true,
  };
}

function renderList(courses: CourseCardData[]) {
  const onAsk = vi.fn();
  render(
    <CoursePanelContext.Provider value={mockPanel}>
      <CourseRecommendations courses={courses} onAsk={onAsk} />
    </CoursePanelContext.Provider>,
  );
  return { onAsk };
}

describe('CourseRecommendations (FR-45/47)', () => {
  it('renders every card, with no reveal-more pagination step', () => {
    const courses = Array.from({ length: 9 }, (_, i) => card(`CS ${i}`));
    renderList(courses);
    for (const c of courses) expect(screen.getByText(`${c.code} title`)).toBeTruthy();
    expect(screen.queryByText('Show more courses')).toBeNull();
  });

  it('wraps the cards in the bounded, internally-scrollable container', () => {
    renderList([card('CS 1')]);
    const list = screen.getByText('CS 1 title').closest('ul');
    expect(list?.className).toContain('course-list-scroll');
  });

  it('hides "Suggest more courses" for a single-course list — that reads as a direct lookup', () => {
    renderList([card('CS 1')]);
    expect(screen.queryByRole('button', { name: /Suggest more courses/ })).toBeNull();
  });

  it('shows "Suggest more courses" for an actual batch, as an ordinary visible ask', () => {
    const { onAsk } = renderList([card('CS 1'), card('CS 2')]);
    const button = screen.getByRole('button', { name: /Suggest more courses/ });
    fireEvent.click(button);
    expect(onAsk).toHaveBeenCalledWith('Can you suggest more courses for Fall 2026?');
  });
});
