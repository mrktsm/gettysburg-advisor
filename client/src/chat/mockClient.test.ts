// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { mockClient } from './mockClient';

afterEach(() => vi.useRealTimers());

it('aborts the mock reasoning delay and clears its timer', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const iterator = mockClient.stream([{ id: '1', role: 'user', content: 'Hello' }], controller.signal)[Symbol.asyncIterator]();
  const pending = iterator.next();
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(vi.getTimerCount()).toBe(0);
});

it('does not start a mock timer for an already cancelled request', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  controller.abort();
  const iterator = mockClient.stream([], controller.signal)[Symbol.asyncIterator]();
  await expect(iterator.next()).rejects.toMatchObject({ name: 'AbortError' });
  expect(vi.getTimerCount()).toBe(0);
});
