/** Tiny pub/sub so a `410` noticed deep in a fetch call (apiFetch) can tell
 * the UI (the privacy-notice gate) that the session was cleared and a new
 * one is needed.
 */
type Listener = () => void;
const listeners = new Set<Listener>();

/** Notifies subscribers that the stored session was invalidated and cleared. */
export function notifySessionExpired(): void {
  listeners.forEach((listener) => listener());
}

/** Subscribes to session-expired notifications; returns an unsubscribe function. */
export function onSessionExpired(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const changedListeners = new Set<Listener>();
export function notifySessionChanged(): void { changedListeners.forEach((listener) => listener()); }
export function onSessionChanged(listener: Listener): () => void {
  changedListeners.add(listener);
  return () => { changedListeners.delete(listener); };
}
