import { API_URL } from '../config';
import { clearSession, getToken } from '../session/tokenStorage';
import { notifySessionExpired } from '../session/sessionEvents';

/**
 * Fetches a backend path, attaching the stored session token as
 * `X-Session-Id` when there is one. Shared by the `POST /sessions` call and
 * `httpClient.ts`'s `/chat` call, so header-attachment logic exists once.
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

  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (response.status === 410) {
    clearSession();
    notifySessionExpired();
  }
  return response;
}
