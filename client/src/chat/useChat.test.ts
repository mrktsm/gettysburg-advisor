// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatClient, ChatEvent, Message } from '../types';
import type { CourseCardData } from '../types/course';
import { useChat } from './useChat';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// Deliberately does not honor abort: exercise delayed events and old failures.
function controlledClient() {
  const requests: {
    history: Message[];
    signal: AbortSignal;
    next: ReturnType<typeof deferred<ChatEvent | undefined>>;
  }[] = [];
  const client: ChatClient = {
    async *stream(history, signal) {
      const request = { history, signal, next: deferred<ChatEvent | undefined>() };
      requests.push(request);
      while (true) {
        const event = await request.next.promise;
        request.next = deferred<ChatEvent | undefined>();
        if (!event) return;
        yield event;
      }
    },
  };
  return { client, requests };
}

const course: CourseCardData = {
  id: 'cs216', code: 'CS 216', title: 'Data Structures', term: 'Fall 2026', credits: 1,
  summary: 'Algorithms', description: '', prerequisites: '', sections: [],
};

afterEach(cleanup);

describe('chat cancellation', () => {
  it('stops while reasoning and immediately sends again without an empty assistant', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('First question'));
    await act(async () => requests[0].next.resolve({ type: 'tool', name: 'lookup_course', arguments: {} }));
    expect(result.current.tool?.name).toBe('lookup_course');
    act(() => {
      result.current.stop();
      result.current.send('Second question');
    });
    expect(requests[0].signal.aborted).toBe(true);
    expect(requests[1].history.map((m) => m.content)).toEqual(['First question', 'Second question']);
    expect(result.current.tool).toBeNull();
    // The first stream responds late; it must not alter or finish the second one.
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Stale answer' }));
    expect(result.current.status).toBe('streaming');
    expect(result.current.messages.some((m) => m.content === 'Stale answer')).toBe(false);
    await act(async () => requests[1].next.resolve({ type: 'text', text: 'New answer' }));
    await act(async () => requests[1].next.resolve(undefined));
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.messages.at(-1)?.content).toBe('New answer');
  });

  it('returns to idle before the transport settles and allows retry', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Question'));
    act(() => result.current.stop());
    expect(result.current.status).toBe('idle');
    expect(result.current.messages.map((m) => m.role)).toEqual(['user']);
    act(() => result.current.retry());
    expect(requests[1].history.map((m) => m.content)).toEqual(['Question']);
    await act(async () => requests[0].next.reject(new Error('Late cancellation error')));
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('streaming');
    await act(async () => requests[1].next.resolve(undefined));
    expect(result.current.messages.map((m) => m.role)).toEqual(['user']);
  });

  it('keeps partial text when stopped and replaces it on retry', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Question'));
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Partial reply' }));
    act(() => result.current.stop());
    expect(result.current.messages.at(-1)?.content).toBe('Partial reply');
    expect(result.current.status).toBe('idle');
    act(() => result.current.retry());
    expect(requests[1].history).toHaveLength(1);
    await act(async () => requests[1].next.resolve({ type: 'text', text: 'Replacement' }));
    await act(async () => requests[1].next.resolve(undefined));
    expect(result.current.messages.at(-1)?.content).toBe('Replacement');
    await act(async () => requests[0].next.resolve(undefined));
  });

  it('preserves course-card-only replies on cancellation', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Show courses'));
    await act(async () => requests[0].next.resolve({ type: 'courses', courses: [course] }));
    act(() => result.current.stop());
    expect(result.current.messages.at(-1)?.parts).toEqual([{ type: 'courses', courses: [course] }]);
    await act(async () => requests[0].next.resolve(undefined));
  });

  it('shows real failures and removes blank replies', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Question'));
    await act(async () => requests[0].next.reject(new Error('Network unavailable')));
    expect(result.current.error).toBe('Network unavailable');
    expect(result.current.status).toBe('idle');
    expect(result.current.messages).toHaveLength(1);
  });

  it('aborts on unmount and ignores late failures', async () => {
    const { client, requests } = controlledClient();
    const { result, unmount } = renderHook(() => useChat(client));
    act(() => result.current.send('Question'));
    unmount();
    expect(requests[0].signal.aborted).toBe(true);
    await act(async () => requests[0].next.reject(new Error('Late failure')));
  });
});
