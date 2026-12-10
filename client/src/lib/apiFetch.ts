import { API_URL } from '../config';
import { classDemoFetch } from '../chat/classDemo';
import { isClassDemo } from '../chat/preview';
import { ensureSession } from '../session/session';
import { clearSession, getToken } from '../session/tokenStorage';
import { notifySessionExpired } from '../session/sessionEvents';

/**
 * Fetches a backend path, attaching the stored session token as
 * `X-Session-Id` when there is one. Shared by `httpClient.ts`'s `/chat` call
 * and every other backend call, so header-attachment logic exists once.
 *
 * Every call first makes sure a session exists (or is already being
 * created) via `ensureSession()` — cheap when one already does (just a
 * sessionStorage read, no network call). Without this, a request that fires
 * in the brief window right after a `410` clears the stored token but
 * before that same `410`'s own recovery has stored a new one (e.g. "My
 * Profile" opening its own fetch independently of whichever request
 * actually 410'd) goes out with no token at all, itself gets rejected the
 * same way, and looks like the session is broken again when it's really
 * just this race. `ensureSession()`'s own in-flight dedup means every such
 * caller shares the one recovery in progress rather than racing it.
 * Best-effort: a mode with no real backend (mock replies, the course-list
 * preview) has nothing to establish, so a failure here is swallowed and the
 * request still goes out, tokenless, same as before this existed.
 *
 * `cache: 'no-store'` on every request: these endpoints key entirely on the
 * `X-Session-Id` header, which the browser's HTTP cache does not vary on
 * (no `Vary` header names it, and couldn't reliably either) — without this,
 * a GET to the same URL (e.g. `/intake/profile`, no query string) can be
 * answered from disk cache with a stale status from an earlier session,
 * a once-genuine `410` included, and keep being replayed indefinitely
 * (surviving even a backend restart, since nothing about it ever reaches
 * the network again).
 *
 * A `410 Gone` means the session is missing, unknown, or ended: this clears
 * the stored token (and notice acknowledgement) and tells any listener
 * (the privacy-notice gate) so it can start a fresh session and re-show the
 * notice.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (isClassDemo) return classDemoFetch(path, init);
  try {
    await ensureSession();
  } catch {
    // No session to be had right now -- fall through and send the request
    // tokenless, same as if this guard didn't exist.
  }
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('X-Session-Id', token);

  const response = await fetch(`${API_URL}${path}`, { ...init, headers, cache: 'no-store' });
  if (response.status === 410 && getToken() === token) {
    clearSession();
    notifySessionExpired();
  }
  return response;
}
