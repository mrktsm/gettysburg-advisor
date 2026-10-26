import { apiFetch } from '../lib/apiFetch';
import { getToken, isNoticeAcknowledged, setNoticeAcknowledged, setToken } from './tokenStorage';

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
      const response = await apiFetch('/sessions', { method: 'POST' });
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
