/**
 * Where this tab's anonymous session lives: `sessionStorage`, not
 * `localStorage`, so one tab's session never leaks into another's and
 * nothing survives the tab closing.
 */
const TOKEN_KEY = 'sessionToken';
const ACK_KEY = 'privacyNoticeAcknowledged';

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // sessionStorage unavailable (e.g. private browsing); the session still
    // works for the lifetime of this page load, just not across reloads.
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
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ACK_KEY);
  } catch {
    // ignore
  }
}
