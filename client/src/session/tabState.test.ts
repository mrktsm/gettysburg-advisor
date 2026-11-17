// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSession, getToken, setNoticeAcknowledged, setToken, isNoticeAcknowledged } from './tokenStorage';
import { loadChat, loadPlan, saveTabState } from './tabState';
import { previewPlan } from '../chat/coursePreview';

beforeEach(() => { sessionStorage.clear(); setToken('session-one'); });
afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });

describe('temporary tab storage', () => {
  it('retains full course cards, attachments and completed checkpoints', () => {
    const c = previewPlan[0].course;
    const messages = [
      { id: 'u', role: 'user' as const, content: 'Tell me more', about: c },
      { id: 'a', role: 'assistant' as const, content: 'Here', contextId: 'checkpoint', parts: [{ type: 'courses' as const, courses: [c] }] },
    ];
    saveTabState('chat', getToken(), { messages, pending: null });
    expect(loadChat(getToken())?.messages).toEqual(messages);
  });

  it('restores streaming output as a cancelled turn without its partial checkpoint', () => {
    saveTabState('chat', getToken(), { messages: [
      { id: 'u0', role: 'user', content: 'Earlier' },
      { id: 'a0', role: 'assistant', content: 'Completed', contextId: 'keep' },
      { id: 'u', role: 'user', content: 'Next' },
      { id: 'a', role: 'assistant', content: 'Partial', contextId: 'drop' },
    ], pending: { userId: 'u', replyId: 'a' } });
    const restored = loadChat(getToken())!;
    expect(restored.pending).toBeNull();
    expect(restored.messages[1].contextId).toBe('keep');
    expect(restored.messages.slice(2).every((m) => m.cancelled && !m.contextId)).toBe(true);
  });

  it('removes empty interrupted placeholders but retains the stopped question', () => {
    saveTabState('chat', getToken(), { messages: [{ id: 'u', role: 'user', content: 'Pending' }, { id: 'a', role: 'assistant', content: '' }], pending: { userId: 'u', replyId: 'a' } });
    expect(loadChat(getToken())?.messages).toEqual([{ id: 'u', role: 'user', content: 'Pending', cancelled: true, contextId: undefined }]);
  });

  it('isolates tokens and clears chat, plan, email and acknowledgment on replacement/end', () => {
    saveTabState('chat', getToken(), { messages: [], pending: null });
    saveTabState('plan', getToken(), { entries: previewPlan, term: 'Fall 2026', applied: ['r1'], outcomes: {} });
    expect(loadPlan('different-session')).toBeNull();
    setNoticeAcknowledged();
    sessionStorage.setItem('gettysburg-email-username', 'student');
    setToken('session-two');
    expect(loadChat(getToken())).toBeNull();
    expect(isNoticeAcknowledged()).toBe(false);
    expect(sessionStorage.getItem('gettysburg-email-username')).toBeNull();
    saveTabState('chat', getToken(), { messages: [], pending: null });
    clearSession();
    expect(getToken()).toBeNull();
    expect(sessionStorage.getItem('advisorTab:chat')).toBeNull();
  });

  it.each(['{broken', JSON.stringify({ version: 0 }), JSON.stringify({ version: 1, token: 'session-one', data: { messages: [{ role: 'oops' }], pending: null } })])('ignores malformed or older state', (raw) => {
    sessionStorage.setItem('advisorTab:chat', raw);
    expect(loadChat(getToken())).toBeNull();
    expect(sessionStorage.getItem('advisorTab:chat')).toBeNull();
  });

  it('rejects malformed nested course cards and plan entries', () => {
    sessionStorage.setItem('advisorTab:plan', JSON.stringify({ version: 1, token: getToken(), data: { entries: [{ course: { id: 'x' }, section: 'A', slot: 'week' }], applied: [], term: null, outcomes: {} } }));
    expect(loadPlan(getToken())).toBeNull();
    sessionStorage.setItem('advisorTab:chat', JSON.stringify({ version: 1, token: getToken(), data: { messages: [{ id: 'a', role: 'assistant', content: '', parts: [{ type: 'courses', courses: [null] }] }], pending: null } }));
    expect(loadChat(getToken())).toBeNull();
  });

  it('handles blocked storage and quota failures without retaining stale data', () => {
    saveTabState('chat', getToken(), { messages: [], pending: null });
    const token = getToken();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); });
    expect(() => saveTabState('chat', token, { messages: [], pending: null })).not.toThrow();
    expect(loadChat(token)).toBeNull();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked'); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('Blocked'); });
    expect(loadChat(token)).toBeNull();
    expect(loadPlan(token)).toBeNull();
    expect(() => clearSession()).not.toThrow();
  });
});

it('keeps the anonymous token in memory when session storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked'); });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('Blocked'); });
  setToken('memory-only');
  expect(getToken()).toBe('memory-only');
  clearSession();
  expect(getToken()).toBeNull();
  vi.restoreAllMocks();
  clearSession();
});
