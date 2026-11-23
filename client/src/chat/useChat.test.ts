// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    conversationId?: string;
    signal: AbortSignal;
    next: ReturnType<typeof deferred<ChatEvent | undefined>>;
  }[] = [];
  const client: ChatClient = {
    async *stream(history, signal, conversationId) {
      const request = { history, signal, conversationId, next: deferred<ChatEvent | undefined>() };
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
  summary: 'Algorithms', description: '', prerequisites: '', sections: [], eligible: true,
};

afterEach(cleanup);

describe('editing user messages', () => {
  const history: Message[] = [
    { id: 'u1', role: 'user', content: 'First question' },
    { id: 'a1', role: 'assistant', content: 'First reply', contextId: 'keep' },
    { id: 'u2', role: 'user', content: 'Old question', about: course, cancelled: true },
    { id: 'a2', role: 'assistant', content: 'Old reply', contextId: 'discard' },
    { id: 'u3', role: 'user', content: 'Later question' },
  ];

  it('replaces an earlier question and regenerates using only the preceding checkpoint', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client, history));
    act(() => result.current.edit('u2', '  Revised question  '));
    expect(requests[0].history).toEqual([
      ...history.slice(0, 2),
      { ...history[2], content: 'Revised question', cancelled: false },
    ]);
    expect(result.current.messages.some((m) => m.id === 'a2' || m.id === 'u3')).toBe(false);
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Revised reply' }));
    await act(async () => requests[0].next.resolve(undefined));
    expect(result.current.messages.at(-1)?.content).toBe('Revised reply');
  });

  it('can edit the first message without carrying any old checkpoints', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client, history));
    act(() => result.current.edit('u1', 'New first question'));
    expect(requests[0].history).toEqual([{ ...history[0], content: 'New first question', cancelled: false }]);
    await act(async () => requests[0].next.reject(new Error('Offline')));
    expect(result.current.error).toBe('Offline');
    act(() => result.current.retry());
    expect(requests[1].history[0].content).toBe('New first question');
    await act(async () => requests[1].next.resolve(undefined));
  });

  it('ignores empty edits, invalid targets, and edits during streaming', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client, history));
    act(() => {
      result.current.edit('u1', '  ');
      result.current.edit('a1', 'Assistant edit');
      result.current.edit('missing', 'Unknown');
    });
    expect(requests).toHaveLength(0);
    expect(result.current.messages).toEqual(history);
    act(() => {
      result.current.send('Next');
      result.current.edit('u1', 'Blocked');
    });
    expect(requests).toHaveLength(1);
    expect(result.current.messages[0].content).toBe('First question');
    await act(async () => requests[0].next.resolve(undefined));
  });
});

describe('send options', () => {
  it('tags the created message with silent when passed', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('(I just updated my profile in the My Profile panel.)', undefined, { silent: true }));
    expect(result.current.messages[0]).toMatchObject({ content: '(I just updated my profile in the My Profile panel.)', silent: true });
    await act(async () => requests[0].next.resolve(undefined));
  });

  it('omits the flag for an ordinary typed message', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Suggest some courses'));
    expect(result.current.messages[0].silent).toBeUndefined();
    await act(async () => requests[0].next.resolve(undefined));
  });
});

describe('courses added to the plan', () => {
  it('keeps them in the reply as a plan part, in order with the text around them', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Add CS 216 to my plan'));
    await act(async () => requests[0].next.resolve({ type: 'plan', courses: [course] }));
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Added it.' }));
    await act(async () => requests[0].next.resolve(undefined));
    expect(result.current.messages.at(-1)?.parts).toEqual([
      { type: 'plan', courses: [course] },
      { type: 'text', text: 'Added it.' },
    ]);
    expect(result.current.status).toBe('idle');
  });

  it('counts a reply of only a plan part as a reply, so it is not discarded', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Add CS 216'));
    await act(async () => requests[0].next.resolve({ type: 'plan', courses: [course] }));
    await act(async () => requests[0].next.resolve(undefined));
    expect(result.current.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
  });
});

describe('the assistant updating the profile mid-conversation', () => {
  const profile = {
    profile_id: 1, name: null, class_year: 'Sophomore', captured_at: '2026-01-01',
    interests: [], majors: [], minors: [], courses: [],
  };

  it('hands the updated profile to onProfileUpdated instead of the reply', async () => {
    const { client, requests } = controlledClient();
    const onProfileUpdated = vi.fn();
    const { result } = renderHook(() => useChat(client, undefined, onProfileUpdated));
    act(() => result.current.send("I'm a Sophomore"));
    await act(async () => requests[0].next.resolve({ type: 'profile', profile }));
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Noted!' }));
    await act(async () => requests[0].next.resolve(undefined));
    expect(onProfileUpdated).toHaveBeenCalledWith(profile);
    expect(result.current.messages.at(-1)?.parts).toEqual([{ type: 'text', text: 'Noted!' }]);
  });

  it('does not require an onProfileUpdated callback', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send("I'm a Sophomore"));
    await act(async () => requests[0].next.resolve({ type: 'profile', profile }));
    await act(async () => requests[0].next.resolve(undefined));
    expect(result.current.status).toBe('idle');
  });
});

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
    expect(requests[1].history.map((m) => m.content)).toEqual(['Second question']);
    expect(result.current.messages[0]).toMatchObject({ content: 'First question', cancelled: true });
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

  it('appends a course_card event as its own reply part (FR-46)', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('I’m interested in this course'));
    await act(async () => requests[0].next.resolve({ type: 'course_card', courses: [course] }));
    expect(result.current.messages.at(-1)?.parts).toEqual([{ type: 'course_card', courses: [course] }]);
    await act(async () => requests[0].next.resolve(undefined));
  });

  it('appends a plan_removed event as its own reply part (FR-49)', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Remove CS 216 from my plan'));
    const removed = [{ id: course.id, code: course.code }];
    await act(async () => requests[0].next.resolve({ type: 'plan_removed', courses: removed }));
    expect(result.current.messages.at(-1)?.parts).toEqual([{ type: 'plan_removed', courses: removed }]);
    await act(async () => requests[0].next.resolve(undefined));
  });

  it.each(['reasoning', 'text', 'cards'] as const)(
    'excludes a stopped MATH 321 turn from the MATH 331 request during %s', async (phase) => {
      const { client, requests } = controlledClient();
      const earlier: Message[] = [
        { id: 'earlier-user', role: 'user', content: 'Use Fall 2026' },
        { id: 'earlier-reply', role: 'assistant', content: 'I will use Fall 2026.', contextId: 'completed-context' },
      ];
      const { result } = renderHook(() => useChat(client, earlier));
      act(() => result.current.send('Tell me about MATH 321'));
      if (phase === 'text') {
        await act(async () => requests[0].next.resolve({ type: 'text', text: 'MATH 321 partial answer' }));
      } else if (phase === 'cards') {
        await act(async () => requests[0].next.resolve({
          type: 'courses', courses: [{ ...course, code: 'MATH 321' }],
        }));
      }
      act(() => {
        result.current.stop();
        result.current.send('Tell me about MATH 331');
      });
      expect(requests[1].history.map((message) => message.content)).toEqual([
        ...earlier.map((message) => message.content), 'Tell me about MATH 331',
      ]);
      expect(requests[1].history[1].contextId).toBe('completed-context');
      const stopped = result.current.messages.filter((message) => message.cancelled);
      expect(stopped[0].content).toBe('Tell me about MATH 321');
      expect(stopped).toHaveLength(phase === 'reasoning' ? 1 : 2);
      // Late events from the canceled request cannot affect the new turn.
      await act(async () => requests[0].next.resolve({ type: 'text', text: 'Late MATH 321 answer' }));
      expect(result.current.messages.some((message) => message.content.includes('Late'))).toBe(false);
      await act(async () => requests[1].next.resolve({ type: 'text', text: 'MATH 331 answer' }));
      await act(async () => requests[1].next.resolve(undefined));
      act(() => result.current.send('What are its prerequisites?'));
      expect(requests[2].history.some((message) => message.content.includes('321'))).toBe(false);
      expect(requests[2].history.some((message) => message.content === 'MATH 331 answer')).toBe(true);
      await act(async () => requests[2].next.resolve(undefined));
    },
  );

  it('shows real failures and removes blank replies', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Question'));
    await act(async () => requests[0].next.reject(new Error('Network unavailable')));
    expect(result.current.error).toBe('Network unavailable');
    expect(result.current.status).toBe('idle');
    expect(result.current.messages).toHaveLength(1);
  });

  it('keeps checkpoints on completed replies and branches retry from the previous reply', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Math requirements'));
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Requirements' }));
    await act(async () => requests[0].next.resolve({ type: 'context', context_id: 'first' }));
    await act(async () => requests[0].next.resolve(undefined));
    expect(result.current.messages.at(-1)?.contextId).toBe('first');
    expect(result.current.messages.at(-1)?.parts).toEqual([{ type: 'text', text: 'Requirements' }]);
    act(() => result.current.send('Which are electives?'));
    expect(requests[1].history[1].contextId).toBe('first');
    await act(async () => requests[1].next.resolve({ type: 'text', text: 'Electives' }));
    await act(async () => requests[1].next.resolve({ type: 'context', context_id: 'second' }));
    await act(async () => requests[1].next.resolve(undefined));
    act(() => result.current.retry());
    expect(requests[2].history.map((m) => m.contextId).filter(Boolean)).toEqual(['first']);
    await act(async () => requests[2].next.resolve(undefined));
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

describe('conversation restoration', () => {
  it('restores messages and checkpoints without sending again', async () => {
    const { setToken, clearSession } = await import('../session/tokenStorage');
    setToken('reload-test');
    const { client, requests } = controlledClient();
    const first = renderHook(() => useChat(client, [], undefined, true));
    act(() => first.result.current.send('Remember me', course));
    await act(async () => requests[0].next.resolve({ type: 'courses', courses: [course] }));
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Saved answer' }));
    await act(async () => requests[0].next.resolve({ type: 'context', context_id: 'completed-context' }));
    await act(async () => requests[0].next.resolve(undefined));
    const expected = first.result.current.messages;
    first.unmount();
    const second = renderHook(() => useChat(client, [], undefined, true));
    expect(second.result.current.messages).toEqual(expected);
    expect(second.result.current.status).toBe('idle');
    expect(requests).toHaveLength(1);
    act(() => second.result.current.send('Follow-up'));
    expect(requests[1].history[1].contextId).toBe('completed-context');
    await act(async () => requests[1].next.resolve(undefined));
    second.unmount();
    clearSession();
  });

  it('recovers an interrupted stream as stopped, excluding it from a new question', async () => {
    const { setToken, clearSession } = await import('../session/tokenStorage');
    setToken('interrupted-test');
    const { client, requests } = controlledClient();
    const first = renderHook(() => useChat(client, [], undefined, true));
    act(() => first.result.current.send('Interrupted question'));
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Partial output' }));
    first.unmount();
    const second = renderHook(() => useChat(client, [], undefined, true));
    expect(second.result.current.status).toBe('idle');
    expect(second.result.current.messages.every((m) => m.cancelled)).toBe(true);
    expect(requests).toHaveLength(1);
    act(() => second.result.current.send('New question'));
    expect(requests[1].history).toHaveLength(1);
    expect(requests[1].history[0].content).toBe('New question');
    await act(async () => requests[1].next.resolve(undefined));
    second.unmount();
    clearSession();
  });

  it('does not restore real session state into mock or preview hooks', async () => {
    const { setToken, clearSession } = await import('../session/tokenStorage');
    const { saveTabState } = await import('../session/tabState');
    setToken('real');
    saveTabState('chat', 'real', { messages: [{ id: 'u', role: 'user', content: 'Private conversation' }], pending: null });
    const { client } = controlledClient();
    const { result, unmount } = renderHook(() => useChat(client, [{ id: 'preview', role: 'user', content: 'Preview' }]));
    expect(result.current.messages[0].id).toBe('preview');
    unmount();
    clearSession();
  });

  it('reset aborts active requests and ignores their late output', async () => {
    const { client, requests } = controlledClient();
    const { result } = renderHook(() => useChat(client));
    act(() => result.current.send('Old session'));
    act(() => result.current.reset());
    expect(requests[0].signal.aborted).toBe(true);
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Late' }));
    expect(result.current.messages).toEqual([]);
    expect(result.current.status).toBe('idle');
  });
});

it('keeps the original conversation identity after restoring trimmed history', async () => {
  const { setToken, clearSession } = await import('../session/tokenStorage');
  const { saveTabState } = await import('../session/tabState');
  setToken('trimmed-hook');
  saveTabState('chat', 'trimmed-hook', { conversationId: 'original-first-question', trimmed: true, messages: [
    { id: 'recent-user', role: 'user', content: 'Recent question' },
    { id: 'recent-reply', role: 'assistant', content: 'Recent answer', contextId: 'keep-context' },
  ], pending: null });
  const { client, requests } = controlledClient();
  const { result, unmount } = renderHook(() => useChat(client, [], undefined, true));
  expect(result.current.retentionStatus).toBe('trimmed');
  act(() => result.current.send('Next question'));
  expect(requests[0].conversationId).toBe('original-first-question');
  expect(requests[0].history[1].contextId).toBe('keep-context');
  await act(async () => requests[0].next.resolve(undefined));
  unmount();
  clearSession();
});

it('warns when saving fails and retries locally without another model request', async () => {
  const { setToken, clearSession } = await import('../session/tokenStorage');
  setToken('save-retry');
  const { client, requests } = controlledClient();
  const { result, unmount } = renderHook(() => useChat(client, [], undefined, true));
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
  act(() => result.current.send('Keep this live'));
  expect(result.current.retentionStatus).toBe('failed');
  expect(result.current.messages[0].content).toBe('Keep this live');
  write.mockRestore();
  act(() => result.current.retrySave());
  expect(result.current.retentionStatus).toBe('saved');
  expect(requests).toHaveLength(1);
  await act(async () => requests[0].next.resolve(undefined));
  unmount();
  clearSession();
});
