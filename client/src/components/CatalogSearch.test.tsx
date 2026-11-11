// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CatalogSearch, type CatalogOption } from './CatalogSearch';

afterEach(cleanup);

const courseOptions: CatalogOption[] = [
  { id: 'c1', label: 'CS 111 — Introduction to Computer Science' },
  { id: 'c2', label: 'CS 216 — Data Structures and Algorithms' },
];

function renderSearch(options: CatalogOption[] = courseOptions) {
  const onAdd = vi.fn();
  render(
    <CatalogSearch
      label="Search courses"
      placeholder="Search…"
      options={options}
      items={[]}
      getId={(item: CatalogOption) => item.id}
      getName={(item: CatalogOption) => item.label}
      onAdd={onAdd}
      onRemove={() => {}}
    />,
  );
  return { onAdd };
}

describe('CatalogSearch typed-without-spaces matching', () => {
  it('matches "cs111" the same as "cs 111"', () => {
    renderSearch();
    const input = screen.getByLabelText('Search courses');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'cs111' } });
    expect(screen.getByText('CS 111 — Introduction to Computer Science')).toBeTruthy();
    expect(screen.queryByText('CS 216 — Data Structures and Algorithms')).toBeNull();
  });

  it('still matches on the spaced query', () => {
    renderSearch();
    const input = screen.getByLabelText('Search courses');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'cs 111' } });
    expect(screen.getByText('CS 111 — Introduction to Computer Science')).toBeTruthy();
  });

  it('does not match an unrelated query', () => {
    renderSearch();
    const input = screen.getByLabelText('Search courses');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'cs999' } });
    expect(screen.getByText('No matching option found')).toBeTruthy();
  });
});

describe('CatalogSearch closes on selection', () => {
  it('closes the suggestion list after clicking an option, surviving the refocus that follows it', () => {
    renderSearch();
    const input = screen.getByLabelText('Search courses');
    fireEvent.focus(input);
    expect(screen.getByText('CS 111 — Introduction to Computer Science')).toBeTruthy();
    // `add()` itself refocuses the input right after closing the list —
    // without the suppress-reopen guard, that refocus would immediately
    // reopen it, so this also exercises that fix.
    fireEvent.click(screen.getByText('CS 111 — Introduction to Computer Science'));
    expect(screen.queryByText('CS 216 — Data Structures and Algorithms')).toBeNull();
  });
});

describe('CatalogSearch suggestion list sizing', () => {
  it('caps the open suggestion list height and scrolls instead of growing unbounded', () => {
    renderSearch();
    const input = screen.getByLabelText('Search courses');
    fireEvent.focus(input);
    const list = screen.getByText('CS 111 — Introduction to Computer Science').closest('div[class*="max-h-64"]');
    expect(list).toBeTruthy();
    expect(list?.className).toContain('overflow-y-auto');
  });
});
