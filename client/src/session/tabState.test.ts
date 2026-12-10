// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSession, getToken, setNoticeAcknowledged, setToken, isNoticeAcknowledged } from './tokenStorage';
import { loadChat, loadPlan, saveTabState } from './tabState';
import { previewPlan } from '../chat/coursePreview';
import type { Message } from '../types';

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); setToken('session-one'); });
afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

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
    // The notice is acknowledged once per browser, so a new session doesn't bring it back.
    expect(isNoticeAcknowledged()).toBe(true);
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

  it('handles blocked storage and preserves the last usable snapshot on quota failure', () => {
    saveTabState('chat', getToken(), { messages: [], pending: null });
    const token = getToken();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); });
    expect(() => saveTabState('chat', token, { messages: [], pending: null })).not.toThrow();
    expect(loadChat(token)?.messages).toEqual([]);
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

function turns(count: number): Message[] {
  return Array.from({ length: count }, (_, i) => [
    { id: `u${i}`, role: 'user' as const, content: `Question ${i}` },
    { id: `a${i}`, role: 'assistant' as const, content: `Answer ${i}`, contextId: `checkpoint-${i}` },
  ]).flat();
}

it('bounds saved chat by complete turns, preserves identity/checkpoints, and leaves live messages untouched', () => {
  const messages = turns(260);
  expect(saveTabState('chat', getToken(), { messages, pending: null })).toBe('trimmed');
  const saved = loadChat(getToken())!;
  expect(saved.messages).toHaveLength(500);
  expect(saved.messages[0].id).toBe('u10');
  expect(saved.messages.at(-1)?.contextId).toBe('checkpoint-259');
  expect(saved.conversationId).toBe('u0');
  expect(saved.trimmed).toBe(true);
  expect(messages).toHaveLength(520);
});

it('reduces the saved size while keeping the active turn and latest completed checkpoint', () => {
  const messages = turns(3);
  messages[0].content = 'x'.repeat(2_000_000);
  messages.push({ id: 'pending', role: 'user', content: 'New question' }, { id: 'partial', role: 'assistant', content: 'Working' });
  expect(saveTabState('chat', getToken(), { messages, pending: { userId: 'pending', replyId: 'partial' } })).toBe('trimmed');
  const saved = loadChat(getToken())!;
  expect(saved.messages.some((m) => m.contextId === 'checkpoint-2')).toBe(true);
  expect(saved.messages.at(-1)?.cancelled).toBe(true);
  expect(saved.messages.at(-1)?.content).toBe('Working');
  expect(saved.conversationId).toBe('u0');
});

it('retries smaller complete-turn snapshots when the browser quota is below our own limit', () => {
  const original = Storage.prototype.setItem;
  const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (value.length > 1_200) throw new DOMException('Full', 'QuotaExceededError');
    original.call(this, key, value);
  });
  expect(saveTabState('chat', getToken(), { messages: turns(20), pending: null })).toBe('trimmed');
  const saved = loadChat(getToken())!;
  expect(writes.mock.calls.length).toBeGreaterThan(1);
  expect(saved.messages.length).toBeLessThan(40);
  expect(saved.messages[0].role).toBe('user');
  expect(saved.messages.at(-1)?.contextId).toBe('checkpoint-19');
  expect(saved.conversationId).toBe('u0');
});

it('retains the previous chat if even the newest turn cannot fit', () => {
  saveTabState('chat', getToken(), { messages: turns(1), pending: null });
  const result = saveTabState('chat', getToken(), { messages: [{ id: 'large', role: 'user', content: 'x'.repeat(2_000_001) }], pending: null });
  expect(result).toBe('failed');
  expect(loadChat(getToken())?.messages[0].id).toBe('u0');
});

it('never trims plans or their applied-event markers when limits or quota prevent saving', () => {
  const saved = { entries: previewPlan, term: 'Fall 2026', applied: ['removed-course-event'], outcomes: {} };
  saveTabState('plan', getToken(), saved);
  const large = { ...saved, entries: Array.from({ length: 201 }, (_, i) => ({ ...previewPlan[0], course: { ...previewPlan[0].course, id: String(i) } })) };
  expect(saveTabState('plan', getToken(), large)).toBe('failed');
  expect(loadPlan(getToken())).toEqual(saved);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
  expect(saveTabState('plan', getToken(), { ...saved, entries: [] })).toBe('failed');
  expect(loadPlan(getToken())).toEqual(saved);
});
