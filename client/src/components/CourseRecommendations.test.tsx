// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoursePanelContext, type CoursePanelState } from '../chat/coursePanel';
import { CourseRecommendations } from './CourseRecommendations';
import type { CourseCardData } from '../types/course';

afterEach(cleanup);

const mockPanel: CoursePanelState = {
  openId: null, saved: [], plan: [], planOpen: false, planTerm: null, planOutcomes: {},
  showPlanTerm: () => {}, open: () => {}, close: () => {}, toggleSave: () => {}, togglePlan: () => {},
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

  it('always shows "Suggest more courses", even with just one card, sent silently', () => {
    const { onAsk } = renderList([card('CS 1')]);
    const button = screen.getByRole('button', { name: /Suggest more courses/ });
    fireEvent.click(button);
    expect(onAsk).toHaveBeenCalledWith(
      'Can you suggest more courses for Fall 2026?',
      { silent: true, moreCourses: true },
    );
  });

  it('shows a spinner as the list\'s own last row while loading, and disables the button', () => {
    render(
      <CoursePanelContext.Provider value={mockPanel}>
        <CourseRecommendations courses={[card('CS 1')]} onAsk={vi.fn()} loading />
      </CoursePanelContext.Provider>,
    );
    const list = screen.getByText('CS 1 title').closest('ul');
    expect(list?.textContent).toContain('Finding more courses');
    const button = screen.getByRole('button', { name: /Suggest more courses/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('shows no spinner and an enabled button when not loading', () => {
    renderList([card('CS 1')]);
    expect(screen.queryByText('Finding more courses…')).toBeNull();
    const button = screen.getByRole('button', { name: /Suggest more courses/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });
});
