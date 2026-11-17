import { API_URL } from '../config';
import { notifySessionExpired } from './sessionEvents';
import { clearSession, getToken, isNoticeAcknowledged, setNoticeAcknowledged, setToken } from './tokenStorage';

export { isNoticeAcknowledged };
export const acknowledgeNotice = setNoticeAcknowledged;

// Shared by every concurrent caller on the same tick (PrivacyGate, App.tsx's
// profile-fetch) so two mount effects racing before either has stored a
// token still only ever fire one `POST /sessions`, not two.
let inFlight: Promise<string> | null = null;

/**
 * Returns this tab's session token, starting a new anonymous session with
 * `POST /sessions` the first time (or again after a `410` cleared it).
 *
 * Safe to call concurrently from more than one component: a second call that
 * lands before the first's `POST /sessions` has resolved shares that same
 * in-flight request instead of starting its own.
 */
export async function ensureSession(): Promise<string> {
  const existing = getToken();
  if (existing) return existing;

  if (!inFlight) {
    inFlight = (async () => {
      // A raw fetch, not apiFetch: apiFetch itself calls ensureSession()
      // first (see lib/apiFetch.ts) so every other request waits out a
      // session recovery instead of racing it tokenless — routing this one
      // call through apiFetch too would recurse forever.
      const response = await fetch(`${API_URL}/sessions`, { method: 'POST', cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Could not start a session (${response.status}).`);
      }
      const body: { token: string } = await response.json();
      setToken(body.token);
      return body.token;
    })();
  }

  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

/** Explicitly end this session before clearing the tab and requesting a fresh one. */
export async function endSession(): Promise<void> {
  const token = getToken();
  if (token) {
    const response = await fetch(`${API_URL}/sessions`, {
      method: 'DELETE', headers: { 'X-Session-Id': token }, cache: 'no-store',
    });
    if (!response.ok && response.status !== 410) throw new Error('Could not end the session. Please try again.');
  }
  if (getToken() !== token) return;
  clearSession();
  notifySessionExpired();
}
