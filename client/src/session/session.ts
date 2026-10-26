import { apiFetch } from '../lib/apiFetch';
import { getToken, isNoticeAcknowledged, setNoticeAcknowledged, setToken } from './tokenStorage';

export { isNoticeAcknowledged };
export const acknowledgeNotice = setNoticeAcknowledged;

/**
 * Returns this tab's session token, starting a new anonymous session with
 * `POST /sessions` the first time (or again after a `410` cleared it).
 */
export async function ensureSession(): Promise<string> {
  const existing = getToken();
  if (existing) return existing;

  const response = await apiFetch('/sessions', { method: 'POST' });
  if (!response.ok) {
    throw new Error(`Could not start a session (${response.status}).`);
  }
  const body: { token: string } = await response.json();
  setToken(body.token);
  return body.token;
}
