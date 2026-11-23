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
    setToken('tok-existing');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/intake/profile');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('establishes a session first when none is stored yet, then sends the real request with its token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: 'fresh-tok' }), { status: 201 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/intake/profile');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/sessions');
    const headers = fetchMock.mock.calls[1][1]?.headers as Headers;
    expect(headers.get('X-Session-Id')).toBe('fresh-tok');
    expect(getToken()).toBe('fresh-tok');
  });

  it('a session already in progress is shared rather than started twice (the 410-recovery race)', async () => {
    let resolveSessionFetch!: (response: Response) => void;
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSessionFetch = resolve; }))
      .mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    // Two requests race in right after a 410 cleared the token — e.g. "My
    // Profile" opening its own fetch independently of whichever request
    // actually 410'd — before the recovery's new session has resolved.
    const first = apiFetch('/intake/profile');
    const second = apiFetch('/intake/catalogs');
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1); // only one POST /sessions, not two

    resolveSessionFetch(new Response(JSON.stringify({ token: 'shared-tok' }), { status: 201 }));
    await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(3); // one /sessions + the two real requests
    const headers1 = fetchMock.mock.calls[1][1]?.headers as Headers;
    const headers2 = fetchMock.mock.calls[2][1]?.headers as Headers;
    expect(headers1.get('X-Session-Id')).toBe('shared-tok');
    expect(headers2.get('X-Session-Id')).toBe('shared-tok');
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

it('a late 410 from an old token cannot clear a replacement session', async () => {
  setToken('old-session');
  let finish!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise((resolve) => { finish = resolve; })));
  const pending = apiFetch('/intake/profile');
  await Promise.resolve();
  setToken('new-session');
  finish(new Response('{}', { status: 410 }));
  await pending;
  expect(getToken()).toBe('new-session');
});
