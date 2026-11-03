import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../types';
import { canSummarize, fetchSummary } from './summary';

vi.mock('../config', () => ({ API_URL: '/api', USING_MOCK_BACKEND: false }));

const messages: Message[] = [
  { id: 'first-user', role: 'user', content: 'Tell me about MATH 321', cancelled: true },
  { id: 'first-reply', role: 'assistant', content: 'Partial MATH 321 answer', cancelled: true },
  { id: 'second-user', role: 'user', content: 'Tell me about MATH 331' },
  { id: 'second-reply', role: 'assistant', content: 'MATH 331 answer' },
];

afterEach(() => vi.unstubAllGlobals());

describe('summaries after cancellation', () => {
  it('does not count stopped questions and partial replies toward the minimum', () => {
    expect(canSummarize(messages)).toBe(false);
    expect(canSummarize([
      ...messages,
      { id: 'third-user', role: 'user', content: 'What are its prerequisites?' },
      { id: 'third-reply', role: 'assistant', content: 'Prerequisites for MATH 331' },
    ])).toBe(true);
  });

  it('does not send canceled turns to the summary model', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await fetchSummary(messages, new AbortController().signal);
    const payload = JSON.parse(fetch.mock.calls[0][1]?.body as string);
    expect(payload.messages).toEqual([
      { role: 'user', content: 'Tell me about MATH 331' },
      { role: 'assistant', content: 'MATH 331 answer' },
    ]);
  });
});
