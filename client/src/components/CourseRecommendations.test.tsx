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

describe('CourseRecommendations', () => {
  it('shows three courses in a static preview and reveals the rest on demand', () => {
    const courses = Array.from({ length: 9 }, (_, i) => card(`CS ${i}`));
    const { onAsk } = renderList(courses);
    const list = screen.getByRole('list');
    const showMore = screen.getByRole('button', { name: 'Show more' });
    expect(list.children).toHaveLength(3);
    expect(list.classList.contains('course-list-scroll')).toBe(false);
    expect(screen.queryByText('CS 3 title')).toBeNull();
    expect(showMore.getAttribute('aria-expanded')).toBe('false');
    expect(showMore.querySelector('svg')).toBeNull();

    fireEvent.click(showMore);

    expect(list.children).toHaveLength(courses.length);
    expect(list.classList.contains('course-list-scroll')).toBe(true);
    expect(document.activeElement).toBe(list);
    expect(onAsk).not.toHaveBeenCalled();

    const showLess = screen.getByRole('button', { name: 'Show less' });
    expect(showLess.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(showLess);
    expect(list.children).toHaveLength(3);
    expect(list.classList.contains('course-list-scroll')).toBe(false);
  });

  it('shows the whole list without a control when three or fewer courses fit the preview', () => {
    renderList([card('CS 1'), card('CS 2'), card('CS 3')]);
    const list = screen.getByRole('list');
    expect(list.children).toHaveLength(3);
    expect(list.classList.contains('course-list-scroll')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
});
