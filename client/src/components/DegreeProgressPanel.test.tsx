// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DegreeProgressPanel } from './DegreeProgressPanel';
import type { ProgressFetchResult } from '../session/degreeProgress';

afterEach(cleanup);

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});

const notApplicable: ProgressFetchResult = { status: 'not_applicable' };
const ok: ProgressFetchResult = {
  status: 'ok',
  programs: [{
    program: 'Computer Science - BS', programStatus: 'declared', available: true,
    programId: 'CS-S', title: 'Computer Science - BS', lines: [],
  }],
};

describe('DegreeProgressPanel live refresh', () => {
  it('refetches while already open when profileVersion changes, instead of waiting for a close/reopen', async () => {
    const fetchProgress = vi.fn()
      .mockResolvedValueOnce(notApplicable)
      .mockResolvedValueOnce(ok);

    const { rerender } = render(
      <DegreeProgressPanel
        programId="major" title="Major Progress" enabled open
        onClose={() => {}} fetchProgress={fetchProgress}
        emptyMessage="You haven't declared or indicated an intended major yet."
        onFirstLoadResolved={() => {}}
        profileVersion="2026-01-01T00:00:00Z"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("You haven't declared or indicated an intended major yet.")).toBeTruthy();
    });

    // A chat-driven profile update arrives while the panel is still open.
    rerender(
      <DegreeProgressPanel
        programId="major" title="Major Progress" enabled open
        onClose={() => {}} fetchProgress={fetchProgress}
        emptyMessage="You haven't declared or indicated an intended major yet."
        onFirstLoadResolved={() => {}}
        profileVersion="2026-01-01T00:05:00Z"
      />,
    );

    await waitFor(() => {
      expect(fetchProgress).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("You haven't declared or indicated an intended major yet.")).toBeNull();
    });
  });

  it('does not refetch while closed — the next open, not profileVersion, is what refreshes stale data then', async () => {
    const fetchProgress = vi.fn().mockResolvedValueOnce(notApplicable);

    const { rerender } = render(
      <DegreeProgressPanel
        programId="major" title="Major Progress" enabled open={false}
        onClose={() => {}} fetchProgress={fetchProgress}
        onFirstLoadResolved={() => {}}
        profileVersion="2026-01-01T00:00:00Z"
      />,
    );

    await waitFor(() => expect(fetchProgress).toHaveBeenCalledTimes(1));

    rerender(
      <DegreeProgressPanel
        programId="major" title="Major Progress" enabled open={false}
        onClose={() => {}} fetchProgress={fetchProgress}
        onFirstLoadResolved={() => {}}
        profileVersion="2026-01-01T00:05:00Z"
      />,
    );

    expect(fetchProgress).toHaveBeenCalledTimes(1);
  });
});

describe('DegreeProgressPanel never loads forever', () => {
  it('explains the empty state instead of loading when there is no profile to check against', () => {
    const fetchProgress = vi.fn();
    render(
      <DegreeProgressPanel
        programId="major" title="Major Progress" enabled={false} open
        onClose={() => {}} fetchProgress={fetchProgress}
        emptyMessage="You haven't declared or indicated an intended major yet."
        onFirstLoadResolved={() => {}}
      />,
    );
    expect(fetchProgress).not.toHaveBeenCalled();
    expect(screen.getByText("You haven't declared or indicated an intended major yet.")).toBeTruthy();
    expect(screen.queryByText('Loading your progress…')).toBeNull();
  });

  it('shows the error when the request itself fails', async () => {
    const fetchProgress = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    render(
      <DegreeProgressPanel
        programId="curriculum" title="Gettysburg Curriculum" enabled open
        onClose={() => {}} fetchProgress={fetchProgress}
        onFirstLoadResolved={() => {}}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Could not load your progress. Try reopening the panel.')).toBeTruthy();
    });
  });
});
