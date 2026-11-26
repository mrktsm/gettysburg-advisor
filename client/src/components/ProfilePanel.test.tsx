// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePanel } from './ProfilePanel';
import { setToken } from '../session/tokenStorage';
import type { Profile } from '../session/intake';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

beforeEach(() => {
  sessionStorage.clear();
  setToken('tok-existing');
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});

const catalogs = { interests: [], majors: ['Computer Science - BS'], minors: [], courses: [] };

/** Mirrors a profile the chat's `update_profile` tool just saved for an
 * incoming student — `apply_profile_update` defaults a new major's status
 * to "declared" since it has no idea of the frontend's forced-intended
 * rule, so this is the exact shape `ProfilePanel` must open to. */
const savedProfile: Profile = {
  profile_id: 12,
  name: null,
  class_year: 'Incoming Student',
  captured_at: '2026-11-11T00:00:00Z',
  interests: [],
  majors: [{ program: 'Computer Science - BS', status: 'declared' }],
  minors: [],
  courses: [],
};

function mockBackend(profile: Profile | null) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const path = String(url);
    if (path.endsWith('/intake/catalogs')) {
      return Promise.resolve(new Response(JSON.stringify(catalogs), { status: 200 }));
    }
    if (path.endsWith('/intake/profile') && (!init || init.method === undefined)) {
      return Promise.resolve(new Response(JSON.stringify({ status: 'ok', profile }), { status: 200 }));
    }
    if (path.endsWith('/intake/profile') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      return Promise.resolve(new Response(JSON.stringify({
        status: 'ok',
        profile: { ...(profile ?? savedProfile), ...body, class_year: body.class_year },
      }), { status: 200 }));
    }
    return Promise.resolve(new Response('{}', { status: 200 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ProfilePanel opened right after a chat-created profile', () => {
  it('shows the saved Incoming Student class year and major from a profile the chat just created', async () => {
    mockBackend(savedProfile);
    render(<ProfilePanel open onClose={() => {}} onProfileSaved={() => {}} />);

    await waitFor(() => {
      expect(screen.queryByText('Loading your profile…')).toBeNull();
    });

    const classYearButton = screen.getByRole('button', { name: 'Class year' });
    expect(classYearButton.textContent).toContain('Incoming Student');
    expect(screen.getByText('Computer Science - BS')).toBeTruthy();
  });

  it('corrects an already-"declared" major to "intended" once the panel sees the forced class year', async () => {
    mockBackend(savedProfile);
    render(<ProfilePanel open onClose={() => {}} onProfileSaved={() => {}} />);

    await waitFor(() => {
      expect(screen.queryByText('Loading your profile…')).toBeNull();
    });

    await waitFor(() => {
      const dropdown = screen.getByLabelText('Computer Science - BS status') as HTMLSelectElement;
      expect(dropdown.value).toBe('intended');
      expect(dropdown.disabled).toBe(true);
    });
  });
});

describe('ProfilePanel live resync while already open', () => {
  it('picks up a profile change made elsewhere (e.g. the chat) without being closed and reopened', async () => {
    const initial: Profile = {
      profile_id: 20, name: null, class_year: 'First-year', captured_at: '2026-11-11T00:00:00Z',
      interests: [], majors: [], minors: [], courses: [],
    };
    const fetchMock = mockBackend(initial);
    const { rerender } = render(<ProfilePanel open onClose={() => {}} onProfileSaved={() => {}} profile={initial} />);

    await waitFor(() => expect(screen.queryByText('Loading your profile…')).toBeNull());
    expect(screen.queryByText('Computer Science - BS')).toBeNull();

    // The chat's `update_profile` tool saves a new major while this panel sits open — `App.tsx`
    // passes the new `profile` down the same way it would after any other chat event.
    const updatedFromChat: Profile = {
      ...initial, captured_at: '2026-11-11T00:05:00Z',
      majors: [{ program: 'Computer Science - BS', status: 'declared' }],
    };
    const postCallsBefore = fetchMock.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === 'POST').length;
    rerender(<ProfilePanel open onClose={() => {}} onProfileSaved={() => {}} profile={updatedFromChat} />);

    await waitFor(() => expect(screen.getByText('Computer Science - BS')).toBeTruthy());
    // Resyncing from an external change must not autosave it right back out as if it were an edit.
    const postCallsAfter = fetchMock.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === 'POST').length;
    expect(postCallsAfter).toBe(postCallsBefore);
  });
});

describe('ProfilePanel nudges the conversation forward on close after a real edit', () => {
  const initial: Profile = {
    profile_id: 30, name: null, class_year: 'First-year', captured_at: '2026-11-11T00:00:00Z',
    interests: [], majors: [], minors: [], courses: [],
  };

  async function openAndEditClassYear() {
    mockBackend(initial);
    const onAsk = vi.fn();
    const { rerender } = render(
      <ProfilePanel open onClose={() => {}} onProfileSaved={() => {}} onAsk={onAsk} hasConversation />,
    );
    await waitFor(() => expect(screen.queryByText('Loading your profile…')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Class year' }));
    fireEvent.click(screen.getByRole('option', { name: 'Sophomore' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Class year' }).textContent).toContain('Sophomore');
    });
    return { onAsk, rerender };
  }

  it('sends a silent nudge once the panel closes, only after a real edit', async () => {
    const { onAsk, rerender } = await openAndEditClassYear();
    expect(onAsk).not.toHaveBeenCalled();

    rerender(<ProfilePanel open={false} onClose={() => {}} onProfileSaved={() => {}} onAsk={onAsk} hasConversation />);

    expect(onAsk).toHaveBeenCalledTimes(1);
    expect(onAsk).toHaveBeenCalledWith(
      '(I just updated my profile in the My Profile panel.)',
      { silent: true },
    );
  });

  it('keeps edits when the conversation callback changes and uses the latest callback on close', async () => {
    const { onAsk, rerender } = await openAndEditClassYear();
    const latestOnAsk = vi.fn();
    rerender(<ProfilePanel open onClose={() => {}} onProfileSaved={() => {}} onAsk={latestOnAsk} hasConversation />);
    expect(screen.queryByText('Loading your profile…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Class year' }).textContent).toContain('Sophomore');

    rerender(<ProfilePanel open={false} onClose={() => {}} onProfileSaved={() => {}} onAsk={latestOnAsk} hasConversation />);
    expect(onAsk).not.toHaveBeenCalled();
    expect(latestOnAsk).toHaveBeenCalledExactlyOnceWith(
      '(I just updated my profile in the My Profile panel.)', { silent: true },
    );
  });

  it('does not nudge on close when nothing was actually changed', async () => {
    mockBackend(initial);
    const onAsk = vi.fn();
    const { rerender } = render(
      <ProfilePanel open onClose={() => {}} onProfileSaved={() => {}} onAsk={onAsk} hasConversation />,
    );
    await waitFor(() => expect(screen.queryByText('Loading your profile…')).toBeNull());

    rerender(<ProfilePanel open={false} onClose={() => {}} onProfileSaved={() => {}} onAsk={onAsk} hasConversation />);

    expect(onAsk).not.toHaveBeenCalled();
  });

  it('does not nudge on close when there is no conversation yet', async () => {
    const { onAsk, rerender } = await openAndEditClassYear();
    rerender(<ProfilePanel open={false} onClose={() => {}} onProfileSaved={() => {}} onAsk={onAsk} hasConversation={false} />);
    expect(onAsk).not.toHaveBeenCalled();
  });
});
