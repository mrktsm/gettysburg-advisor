// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Slot } from '../chat/plan';
import { CourseCard } from './CourseCard';
import type { CourseCardData } from '../types/course';

afterEach(cleanup);

const course = (overrides: Partial<CourseCardData> = {}): CourseCardData => ({
  id: 'cs216', code: 'CS 216', title: 'Data Structures', term: 'Fall 2026', credits: 1,
  summary: '', description: '', prerequisites: '', sections: [], eligible: true,
  ...overrides,
});

function renderCard(overrides: Partial<CourseCardData> = {}, slot: Slot | null = null) {
  const onSetSlot = vi.fn();
  render(
    <ul>
      <CourseCard
        course={course(overrides)}
        slot={slot}
        open={false}
        onSetSlot={onSetSlot}
        onToggleOpen={() => {}}
        onAsk={() => {}}
      />
    </ul>,
  );
  return { onSetSlot };
}

describe('CourseCard add-to-plan eligibility gating (FR-48)', () => {
  it('is clickable and labeled "Add" when eligible', () => {
    const { onSetSlot } = renderCard({ eligible: true });
    const button = screen.getByRole('button', { name: 'Add CS 216 to plan' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onSetSlot).toHaveBeenCalledOnce();
    expect(onSetSlot).toHaveBeenCalledWith('week');
  });

  it('is disabled and names the reason when not eligible', () => {
    const { onSetSlot } = renderCard({ eligible: false, ineligible_reason: 'CS 111 not yet completed.' });
    const button = screen.getByRole('button', { name: 'CS 216: not eligible — CS 111 not yet completed.' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(onSetSlot).not.toHaveBeenCalled();
  });

  it('falls back to a generic reason when the server gave none', () => {
    renderCard({ eligible: false });
    expect(screen.getByRole('button', { name: 'CS 216: not eligible — prerequisites not met' })).toBeTruthy();
  });

  it('shows a visible warning line naming the missing prerequisite', () => {
    renderCard({ eligible: false, ineligible_reason: 'CS 111 not yet completed.' });
    expect(screen.getByRole('status').textContent).toBe("You haven't met this course's prerequisite: CS 111 not yet completed.");
  });

  it('falls back to a generic warning line when the server gave no reason', () => {
    renderCard({ eligible: false });
    expect(screen.getByRole('status').textContent).toBe("You haven't met this course's prerequisite.");
  });

  it('shows no warning line when eligible', () => {
    renderCard({ eligible: true });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('removing an already-saved course stays available even if it is no longer eligible', () => {
    const { onSetSlot } = renderCard({ eligible: false }, 'week');
    const button = screen.getByRole('button', { name: 'Remove CS 216 from plan' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onSetSlot).toHaveBeenCalledOnce();
  });
});

describe('CourseCard plan and alternative buttons', () => {
  it('offers an alternative button next to the plan button', () => {
    const { onSetSlot } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Add CS 216 as an alternative' }));
    expect(onSetSlot).toHaveBeenCalledWith('alternative');
  });

  it('shows a course on the week as in the plan, and offers to move it to the alternatives', () => {
    const { onSetSlot } = renderCard({}, 'week');
    expect(screen.getByRole('button', { name: 'Remove CS 216 from plan' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Move CS 216 to alternatives' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Move CS 216 to alternatives' }));
    expect(onSetSlot).toHaveBeenCalledWith('alternative');
  });

  it('shows an alternative as saved, and offers to move it to the plan', () => {
    const { onSetSlot } = renderCard({}, 'alternative');
    expect(screen.getByRole('button', { name: 'Remove CS 216 from alternatives' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Move CS 216 to plan' }));
    expect(onSetSlot).toHaveBeenCalledWith('week');
  });

  it('disables the alternative button too when the student is not eligible', () => {
    renderCard({ eligible: false, ineligible_reason: 'CS 111 not yet completed.' });
    const button = screen.getByRole('button', { name: 'CS 216 as an alternative: not eligible — CS 111 not yet completed.' });
    expect(button.hasAttribute('disabled')).toBe(true);
  });
});
