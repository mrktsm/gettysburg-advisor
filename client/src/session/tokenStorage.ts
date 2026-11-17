import { clearTabState } from './tabState';
import { notifySessionChanged } from './sessionEvents';

/**
 * Where this tab's anonymous session lives: `sessionStorage`, not
 * `localStorage`. Reloads retain this tab's state; browser session restore
 * may also restore it. End session explicitly clears it.
 */
const TOKEN_KEY = 'sessionToken';
const ACK_KEY = 'privacyNoticeAcknowledged';
// If storage is blocked, keep the anonymous token only for this page load.
let volatileToken: string | null | undefined;
let lastToken: string | null = null;

export function getToken(): string | null {
  if (volatileToken !== undefined) return volatileToken;
  try {
    lastToken = sessionStorage.getItem(TOKEN_KEY);
    return lastToken;
  } catch {
    return lastToken;
  }
}

export function setToken(token: string): void {
  const previous = getToken();
  if (previous !== token) {
    clearTabState();
    try {
      sessionStorage.removeItem(ACK_KEY);
      sessionStorage.removeItem('gettysburg-email-username');
    } catch { /* Best effort. */ }
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
    volatileToken = undefined;
    lastToken = token;
  } catch {
    volatileToken = token;
    lastToken = token;
    // sessionStorage unavailable (e.g. private browsing); the session still
    // works for the lifetime of this page load, just not across reloads.
  }
  if (previous && previous !== token) {
    try { sessionStorage.removeItem(ACK_KEY); } catch { /* Best effort. */ }
    notifySessionChanged();
  }
}

export function isNoticeAcknowledged(): boolean {
  try {
    return sessionStorage.getItem(ACK_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setNoticeAcknowledged(): void {
  try {
    sessionStorage.setItem(ACK_KEY, 'true');
  } catch {
    // ignore
  }
}

/** Clears the stored token and its acknowledgement, e.g. after a 410 Gone. */
export function clearSession(): void {
  lastToken = null;
  volatileToken = undefined;
  clearTabState();
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ACK_KEY);
    sessionStorage.removeItem('gettysburg-email-username');
  } catch {
    volatileToken = null;
    // ignore
  }
}
