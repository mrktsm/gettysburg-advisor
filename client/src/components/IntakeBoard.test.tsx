// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntakeBoard } from './IntakeBoard';
import { setToken } from '../session/tokenStorage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

beforeEach(() => {
  sessionStorage.clear();
  setToken('tok-intake');
});

const catalogs = {
  interests: [],
  majors: ['Computer Science - BS'],
  minors: [],
  courses: [{ course_id: 'c1', code: 'CS 111', title: 'Intro to Computer Science', subject: 'CS' }],
};

function mockBackend() {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const path = String(url);
    if (path.endsWith('/intake/catalogs')) {
      return Promise.resolve(new Response(JSON.stringify(catalogs), { status: 200 }));
    }
    if (path.endsWith('/intake/profile') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            status: 'ok',
            profile: {
              profile_id: 1,
              captured_at: '2026-11-23T00:00:00Z',
              name: body.name ?? null,
              class_year: body.class_year,
              interests: body.interests,
              majors: body.majors,
              minors: body.minors,
              courses: body.courses,
            },
          }),
          { status: 200 },
        ),
      );
    }
    return Promise.resolve(new Response('{}', { status: 200 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('IntakeBoard — Sophomore/Junior/Senior need a major and a course before continuing', () => {
  it('blocks Continue and clears each message as its requirement is met', async () => {
    mockBackend();
    const onSaved = vi.fn();
    render(<IntakeBoard initialProfile={null} onSaved={onSaved} />);

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sophomore' })).toBeTruthy());
    fireEvent.click(screen.getByRole('radio', { name: 'Sophomore' }));

    const continueButton = screen.getByRole('button', { name: /Continue/ }) as HTMLButtonElement;
    expect(continueButton.disabled).toBe(true);
    expect(screen.getByText(/need at least one declared or intended major/)).toBeTruthy();
    expect(screen.getByText(/need at least one completed or current course/)).toBeTruthy();

    fireEvent.focus(screen.getByLabelText('Search majors'));
    fireEvent.click(await screen.findByText('Computer Science - BS'));
    expect(screen.queryByText(/need at least one declared or intended major/)).toBeNull();
    expect(continueButton.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Search courses'), { target: { value: 'CS 111' } });
    fireEvent.click(await screen.findByText(/CS 111/));
    expect(screen.queryByText(/need at least one completed or current course/)).toBeNull();
    expect(continueButton.disabled).toBe(false);

    fireEvent.click(continueButton);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });
});

describe('IntakeBoard — Senior majors are auto-declared', () => {
  it('locks a newly added major to "declared" once class year is Senior', async () => {
    mockBackend();
    render(<IntakeBoard initialProfile={null} onSaved={vi.fn()} />);

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Senior' })).toBeTruthy());
    fireEvent.click(screen.getByRole('radio', { name: 'Senior' }));

    fireEvent.focus(screen.getByLabelText('Search majors'));
    fireEvent.click(await screen.findByText('Computer Science - BS'));

    const statusDropdown = screen.getByLabelText('Computer Science - BS status') as HTMLSelectElement;
    expect(statusDropdown.value).toBe('declared');
    expect(statusDropdown.disabled).toBe(true);
  });
});
