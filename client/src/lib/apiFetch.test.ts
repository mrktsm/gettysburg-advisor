// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './apiFetch';
import { onSessionExpired } from '../session/sessionEvents';
import { getToken, setToken } from '../session/tokenStorage';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

beforeEach(() => {
  sessionStorage.clear();
});

describe('apiFetch', () => {
  it('never lets the browser serve a cached response — a stale GET /intake/profile 410 must not keep replaying after the backend is fixed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/intake/profile');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('attaches the stored session token as X-Session-Id', async () => {
    setToken('tok-123');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/chat');

    const headers = fetchMock.mock.calls[0][1]?.headers as Headers;
    expect(headers.get('X-Session-Id')).toBe('tok-123');
  });

  it('on a 410, clears the stored token and notifies listeners', async () => {
    setToken('tok-expired');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 410 }));
    vi.stubGlobal('fetch', fetchMock);
    const listener = vi.fn();
    const unsubscribe = onSessionExpired(listener);

    await apiFetch('/intake/profile');

    expect(getToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('a non-410 response does not clear the token', async () => {
    setToken('tok-ok');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/intake/profile');

    expect(getToken()).toBe('tok-ok');
  });
});
