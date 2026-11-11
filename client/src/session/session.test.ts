// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureSession } from './session';
import { getToken, setToken } from './tokenStorage';

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('ensureSession', () => {
  it('returns the existing token without any network call', async () => {
    setToken('tok-existing');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(ensureSession()).resolves.toBe('tok-existing');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates a session with a raw fetch (not apiFetch) when none is stored, and stores the token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: 'new-tok' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(ensureSession()).resolves.toBe('new-tok');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/sessions');
    expect(init).toMatchObject({ method: 'POST' });
    // A raw fetch carries no X-Session-Id -- there's no token yet to send.
    expect(new Headers(init?.headers).get('X-Session-Id')).toBeNull();
    expect(getToken()).toBe('new-tok');
  });

  it('dedupes concurrent callers into a single POST /sessions', async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise((resolve) => { resolveFetch = resolve; }));
    vi.stubGlobal('fetch', fetchMock);

    const first = ensureSession();
    const second = ensureSession();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(new Response(JSON.stringify({ token: 'shared-tok' }), { status: 201 }));
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe('shared-tok');
    expect(b).toBe('shared-tok');
  });

  it('rejects without storing a token when the backend refuses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));
    await expect(ensureSession()).rejects.toThrow();
    expect(getToken()).toBeNull();
  });
});
