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

describe('CourseCard draft planning and prerequisites', () => {
  it('is clickable and labeled "Add" when eligible', () => {
    const { onSetSlot } = renderCard({ eligible: true });
    const button = screen.getByRole('button', { name: 'Add CS 216 to plan' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onSetSlot).toHaveBeenCalledOnce();
    expect(onSetSlot).toHaveBeenCalledWith('week');
  });

  it('lets students plan a course with prerequisites and shows the catalog requirement', () => {
    const { onSetSlot } = renderCard({ eligible: false, ineligible_reason: 'CS 112 not yet completed', prerequisites: 'CS 112 with a C- or better.' });
    expect(screen.getByText('Prerequisites: CS 112 with a C- or better.')).toBeTruthy();
    expect(screen.queryByText(/not yet completed/)).toBeNull();
    const button = screen.getByRole('button', { name: 'Add CS 216 to plan' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onSetSlot).toHaveBeenCalledWith('week');
  });

  it('points to the catalog if the prerequisite text is unavailable', () => {
    renderCard({ eligible: false });
    expect(screen.getByText('Check the catalog for prerequisites.')).toBeTruthy();
  });

  it('removing an already-saved course stays available even if it is no longer eligible', () => {
    const { onSetSlot } = renderCard({ eligible: false }, 'week');
    const button = screen.getByRole('button', { name: 'Remove CS 216 from plan' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onSetSlot).toHaveBeenCalledOnce();
  });
});

describe('CourseCard quick add', () => {
  it('offers icon-only plan and alternative actions', () => {
    const { onSetSlot } = renderCard();
    const add = screen.getByRole('button', { name: 'Add CS 216 to plan' });
    const alternative = screen.getByRole('button', { name: 'Add CS 216 as an alternative' });
    for (const button of [add, alternative]) {
      expect(button.textContent).toBe('');
      expect(button.querySelector('svg')).not.toBeNull();
    }
    fireEvent.click(alternative);
    expect(onSetSlot).toHaveBeenCalledWith('alternative');
  });

  it('lets a saved alternative be removed directly from the card', () => {
    const { onSetSlot } = renderCard({}, 'alternative');
    const alternative = screen.getByRole('button', { name: 'Remove CS 216 from alternatives' });
    expect(alternative.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(alternative);
    expect(onSetSlot).toHaveBeenCalledWith('alternative');
  });

  it('lets students save a course as an alternative when prerequisites are flagged', () => {
    const { onSetSlot } = renderCard({ eligible: false });
    const alternative = screen.getByRole('button', { name: 'Add CS 216 as an alternative' });
    expect(alternative.hasAttribute('disabled')).toBe(false);
    fireEvent.click(alternative);
    expect(onSetSlot).toHaveBeenCalledWith('alternative');
  });

  it('shows a course on the week as already in the plan', () => {
    renderCard({}, 'week');
    expect(screen.getByRole('button', { name: 'Remove CS 216 from plan' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('moves a course from alternatives to the week through the quick action', () => {
    const { onSetSlot } = renderCard({}, 'alternative');
    const button = screen.getByRole('button', { name: 'Move CS 216 to plan' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect(onSetSlot).toHaveBeenCalledWith('week');
  });
});
