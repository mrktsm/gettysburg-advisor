// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Turn } from './types';
import { saveTabState, loadChat } from './session/tabState';
import { clearSession, getToken, setToken } from './session/tokenStorage';
import { notifySessionExpired } from './session/sessionEvents';

vi.mock('./config', () => ({ API_URL: '/api', USING_MOCK_BACKEND: false, SKIP_INTAKE: false }));
vi.mock('./components/PrivacyNotice', () => ({ PrivacyGate: ({ children }: { children: ReactNode }) => children }));
vi.mock('./components/Conversation', () => ({ Conversation: ({ turns, sessionActions }: { turns: Turn[]; sessionActions: ReactNode }) => <div data-testid="conversation">{turns.map((t) => <p key={t.user.id}>{t.user.content} {t.assistant?.content}</p>)}{sessionActions}</div> }));
vi.mock('./components/WelcomeScreen', () => ({ WelcomeScreen: () => <div data-testid="welcome">Welcome</div> }));
vi.mock('./components/IntakeBoard', () => ({ IntakeBoard: () => null }));
vi.mock('./components/PlanPdfButton', () => ({ PlanPdfButton: () => null }));
import App from './App';

beforeEach(() => {
  sessionStorage.clear();
  setToken('app-session');
  saveTabState('chat', getToken(), { messages: [
    { id: 'u', role: 'user', content: 'Saved question' },
    { id: 'a', role: 'assistant', content: 'Saved answer', contextId: 'checkpoint' },
  ], pending: null });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'no_profile', profile: null }), { status: 200 })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it('opens the restored conversation after a full App remount', async () => {
  const first = render(<App />);
  expect(screen.getByTestId('conversation').textContent).toContain('Saved question Saved answer');
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  first.unmount();
  render(<App />);
  expect(screen.getByTestId('conversation').textContent).toContain('Saved question Saved answer');
});

it('clears visible conversation and storage on expiration and returns to welcome', async () => {
  render(<App />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  act(() => { clearSession(); notifySessionExpired(); });
  await waitFor(() => expect(screen.queryByTestId('conversation')).toBeNull());
  expect(screen.getByTestId('welcome')).toBeTruthy();
  expect(loadChat('app-session')).toBeNull();
});

it('resets the UI on token replacement without inheriting the previous chat', async () => {
  render(<App />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  act(() => setToken('replacement-session'));
  await waitFor(() => expect(screen.queryByTestId('conversation')).toBeNull());
  expect(screen.getByTestId('welcome')).toBeTruthy();
  expect(loadChat('replacement-session')?.messages ?? []).toEqual([]);
});

it('End session calls the backend and clears the conversation', async () => {
  render(<App />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));
  act(() => screen.getByRole('button', { name: 'End session' }).click());
  await waitFor(() => expect(getToken()).toBeNull());
  await waitFor(() => expect(screen.queryByTestId('conversation')).toBeNull());
  expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true);
});
