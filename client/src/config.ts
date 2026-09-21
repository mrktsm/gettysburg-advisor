/**
 * Set VITE_API_URL in .env.local to talk to the backend (see .env.example).
 * Leave it unset and the app answers with canned replies, so the UI runs on its own.
 */
export const API_URL = import.meta.env.VITE_API_URL?.trim() ?? '';

export const USING_MOCK_BACKEND = API_URL === '';
