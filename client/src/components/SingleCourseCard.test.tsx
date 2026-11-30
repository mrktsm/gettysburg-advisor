// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CoursePanelContext, type CoursePanelState } from '../chat/coursePanel';
import { SingleCourseCard } from './SingleCourseCard';
import type { CourseCardData } from '../types/course';

afterEach(cleanup);

const mockPanel: CoursePanelState = {
  openId: null, saved: [], plan: [], planOpen: false, planTerm: null, planOutcomes: {},
  showPlanTerm: () => {}, open: () => {}, close: () => {}, toggleSave: () => {}, setCourseSlot: () => {}, togglePlan: () => {},
  removeFromPlan: () => {}, chooseSection: () => {}, moveInPlan: () => {},
};

const course: CourseCardData = {
  id: 'cs216', code: 'CS 216', title: 'Data Structures', term: 'Fall 2026', credits: 1,
  summary: '', description: '', prerequisites: '', sections: [], eligible: true,
};

describe('SingleCourseCard (FR-46/47)', () => {
  it('shows the one course, with none of the recommendation list\'s own chrome', () => {
    render(
      <CoursePanelContext.Provider value={mockPanel}>
        <SingleCourseCard course={course} onAsk={() => {}} />
      </CoursePanelContext.Provider>,
    );
    expect(screen.getByText('Data Structures')).toBeTruthy();
    expect(screen.queryByText(/Recommended/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(screen.getByRole('list').classList.contains('course-list-scroll')).toBe(false);
  });
});
