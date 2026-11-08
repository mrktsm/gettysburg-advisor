/**
 * Set VITE_API_URL in .env.local to talk to the backend (see .env.example).
 * Leave it unset and the app answers with canned replies, so the UI runs on its own.
 */
export const API_URL = import.meta.env.VITE_API_URL?.trim() ?? '';

export const USING_MOCK_BACKEND = API_URL === '';

/**
 * Set VITE_SKIP_INTAKE=true in .env.local to go straight to the chat while developing: no privacy
 * notice, no intake questionnaire, no My Profile button, no "complete your profile" prompts. A session
 * is still opened quietly, so the summary keeps working.
 */
export const SKIP_INTAKE = import.meta.env.VITE_SKIP_INTAKE === 'true';
