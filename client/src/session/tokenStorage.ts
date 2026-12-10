import { clearTabState } from './tabState';
import { notifySessionChanged } from './sessionEvents';

/**
 * Where this tab's anonymous session lives: `sessionStorage`, not
 * `localStorage`. Reloads retain this tab's state; browser session restore
 * may also restore it. Session cleanup clears it.
 */
const TOKEN_KEY = 'sessionToken';
/** The privacy notice's "I understand" — the one thing kept per browser (`localStorage`) rather
 * than per tab, so the notice shows once instead of on every new tab or session. It's a bare
 * yes/no flag, none of the student's information, which still lives and dies with the tab. */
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
  if (previous && previous !== token) notifySessionChanged();
}

export function isNoticeAcknowledged(): boolean {
  try {
    return localStorage.getItem(ACK_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setNoticeAcknowledged(): void {
  try {
    localStorage.setItem(ACK_KEY, 'true');
  } catch {
    // ignore
  }
}

/** Clears the stored token and the tab's saved state, e.g. after a 410 Gone. The privacy notice's
 * acknowledgement belongs to the browser, not the session, so it stays. */
export function clearSession(): void {
  lastToken = null;
  volatileToken = undefined;
  clearTabState();
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem('gettysburg-email-username');
  } catch {
    volatileToken = null;
    // ignore
  }
}
