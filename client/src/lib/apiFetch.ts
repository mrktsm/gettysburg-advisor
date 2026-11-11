import { API_URL } from '../config';
import { clearSession, getToken } from '../session/tokenStorage';
import { notifySessionExpired } from '../session/sessionEvents';

/**
 * Fetches a backend path, attaching the stored session token as
 * `X-Session-Id` when there is one. Shared by the `POST /sessions` call and
 * `httpClient.ts`'s `/chat` call, so header-attachment logic exists once.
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
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('X-Session-Id', token);

  const response = await fetch(`${API_URL}${path}`, { ...init, headers, cache: 'no-store' });
  if (response.status === 410) {
    clearSession();
    notifySessionExpired();
  }
  return response;
}
