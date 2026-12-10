// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent, Message } from '../types';
import type { CourseCardData } from '../types/course';
import { httpClient } from './httpClient';
import { setToken } from '../session/tokenStorage';
import { onSessionExpired } from '../session/sessionEvents';
import { previewPlan } from './coursePreview';

const question: Message = { id: 'user', role: 'user', content: 'What about this course?' };
const encoder = new TextEncoder();

function transport() {
  // A token already in storage, so apiFetch's own ensureSession() check
  // short-circuits without an extra POST /sessions competing for this
  // single-response fetch mock.
  setToken('tok-test');
  let source!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller; }, cancel });
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(body));
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController();
  const iterator = (messages: Message[] = [question]) => httpClient.stream(messages, signal.signal)[Symbol.asyncIterator]();
  return { body, source, cancel, fetch, signal, iterator };
}

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('HTTP chat cancellation and history', () => {
  it('sends the current planner and includes applied edits in tool-only history', async () => {
    const t = transport();
    t.source.close();
    const planner = { revision: 4, entries: previewPlan, open: true, term: 'Fall 2026' };
    const history: Message[] = [
      { id: 'before', role: 'user', content: 'Move CS 216' },
      { id: 'receipt', role: 'assistant', content: '', parts: [{ type: 'plan_update', text: 'CS 216 moved to alternatives.' }] },
      question,
    ];
    await httpClient.stream(history, t.signal.signal, undefined, planner)[Symbol.asyncIterator]().next();
    const payload = JSON.parse(t.fetch.mock.calls[0][1]?.body as string);
    expect(payload.planner).toEqual(planner);
    expect(payload.messages[1].content).toBe('Planner changes: CS 216 moved to alternatives.');
  });

  it('decodes planner events and rejects malformed updates rather than rendering them as text', async () => {
    const t = transport();
    const event = { type: 'planner', baseRevision: 0, message: 'Planner opened.', planner: { revision: 1, entries: [], term: null, open: true } };
    t.source.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
    const iterator = t.iterator();
    expect((await iterator.next()).value).toEqual(event);
    t.source.enqueue(encoder.encode(JSON.stringify({ ...event, planner: { revision: 2, entries: [{}] } }) + '\n'));
    await expect(iterator.next()).rejects.toThrow('invalid planner update');
    expect(t.cancel).toHaveBeenCalledOnce();
  });
  it('sends no empty assistant history and summarizes course-card-only replies', async () => {
    const t = transport();
    t.source.close();
    const course: CourseCardData = {
      id: 'cs216', code: 'CS 216', title: 'Data Structures', term: 'Fall 2026', credits: 1,
      summary: '', description: '', prerequisites: '', sections: [], eligible: true,
    };
    const about = { code: 'CS 216', title: 'Data Structures', term: 'Fall 2026' };
    const iterator = t.iterator([
      { id: 'first', role: 'user', content: 'Show courses' },
      { id: 'blank', role: 'assistant', content: '  ' },
      { id: 'cards', role: 'assistant', content: '', parts: [{ type: 'courses', courses: [course] }] },
      { ...question, about },
    ]);
    await iterator.next();
    const payload = JSON.parse(t.fetch.mock.calls[0][1]?.body as string);
    expect(payload.messages).toEqual([
      { role: 'user', content: 'Show courses' },
      {
        role: 'user',
        content: '(Courses shown: CS 216: Data Structures (Fall 2026))\n\n' + question.content,
        about,
      },
    ]);
    expect(t.body.locked).toBe(false);
    expect(t.cancel).not.toHaveBeenCalled();
  });

  it('sends only messages after the last completed checkpoint', async () => {
    const t = transport();
    t.source.enqueue(encoder.encode('{"type":"context","context_id":"next-checkpoint"}\n'));
    t.source.close();
    const iterator = t.iterator([
      { id: 'first', role: 'user', content: 'Math requirements' },
      { id: 'reply', role: 'assistant', content: 'Core and electives', contextId: 'checkpoint' },
      question,
    ]);
    expect((await iterator.next()).value).toEqual({ type: 'context', context_id: 'next-checkpoint' });
    await iterator.next();
    expect(JSON.parse(t.fetch.mock.calls[0][1]?.body as string)).toEqual({
      conversation_id: 'first', context_id: 'checkpoint',
      messages: [{ role: 'user', content: question.content }],
    });
  });

  it('falls back to visible history when a checkpoint has expired', async () => {
    // A token already in storage, so apiFetch's own ensureSession() doesn't
    // make its own `/sessions` request and steal one of the two responses
    // mocked below for the `/chat` 409-then-retry flow.
    setToken('tok-test');
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response('', { status: 409 }))
      .mockResolvedValueOnce(new Response('{"type":"text","text":"Recovered"}\n'));
    vi.stubGlobal('fetch', fetch);
    const messages: Message[] = [
      { id: 'first', role: 'user', content: 'Math requirements' },
      { id: 'reply', role: 'assistant', content: 'Core and electives', contextId: 'expired' },
      question,
    ];
    const events: ChatEvent[] = [];
    for await (const event of httpClient.stream(messages, new AbortController().signal)) events.push(event);
    expect(events).toEqual([{ type: 'text', text: 'Recovered' }]);
    const payload = JSON.parse(fetch.mock.calls[1][1]?.body as string);
    expect(payload.context_id).toBeUndefined();
    expect(payload.messages).toHaveLength(3);
    expect(payload.conversation_id).toBe('first');
  });

  it('bounds visible history on recovery from an expired long conversation', async () => {
    setToken('tok-test');
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response('', { status: 409 }))
      .mockResolvedValueOnce(new Response(''));
    vi.stubGlobal('fetch', fetch);
    const messages: Message[] = Array.from({ length: 60 }, (_, index) => ({
      id: String(index), role: index % 2 ? 'assistant' : 'user', content: 'x'.repeat(2000),
    }));
    messages[59].contextId = 'expired';
    messages.push(question);
    for await (const event of httpClient.stream(messages, new AbortController().signal)) void event;
    const payload = JSON.parse(fetch.mock.calls[1][1]?.body as string);
    expect(payload.messages.length).toBeLessThanOrEqual(50);
    expect(payload.messages.reduce((n: number, m: Message) => n + m.content.length, 0)).toBeLessThanOrEqual(64000);
    expect(payload.messages[0].role).toBe('user');
    expect(payload.messages.at(-1).content).toBe(question.content);
    expect(payload.conversation_id).toBe('0');
  });

  it('recovers expired history without invalidating the anonymous session', async () => {
    const storage = new Map([['sessionToken', 'existing-session']]);
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    });
    const expired = vi.fn();
    const unsubscribe = onSessionExpired(expired);
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response('', { status: 409 }))
      .mockResolvedValueOnce(new Response(''));
    vi.stubGlobal('fetch', fetch);
    try {
      const messages: Message[] = [
        { id: 'first', role: 'user', content: 'Math requirements' },
        { id: 'reply', role: 'assistant', content: 'Requirements', contextId: 'expired' },
        question,
      ];
      for await (const event of httpClient.stream(messages, new AbortController().signal)) void event;
      expect(expired).not.toHaveBeenCalled();
      expect(storage.get('sessionToken')).toBe('existing-session');
      for (const [, init] of fetch.mock.calls) {
        expect(new Headers(init?.headers).get('X-Session-Id')).toBe('existing-session');
      }
    } finally {
      unsubscribe();
    }
  });

  it('does not retry a 410 session expiration as a history recovery', async () => {
    setToken('tok-test');
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('', { status: 410 }));
    vi.stubGlobal('fetch', fetch);
    const messages: Message[] = [
      { id: 'first', role: 'user', content: 'Math requirements' },
      { id: 'reply', role: 'assistant', content: 'Requirements', contextId: 'checkpoint' },
      question,
    ];
    const iterator = httpClient.stream(messages, new AbortController().signal)[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toThrow('410');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('cancels a pending read during reasoning and releases the reader', async () => {
    const t = transport();
    const remove = vi.spyOn(t.signal.signal, 'removeEventListener');
    const pending = t.iterator().next();
    // Allow fetch to resolve and the stream reader to start waiting.
    await Promise.resolve();
    t.signal.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(t.cancel).toHaveBeenCalledOnce();
    expect(t.body.locked).toBe(false);
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('does not yield buffered events after cancellation', async () => {
    const t = transport();
    t.source.enqueue(encoder.encode('{"type":"text","text":"First"}\n{"type":"text","text":"Late"}\n'));
    const iterator = t.iterator();
    expect((await iterator.next()).value).toEqual({ type: 'text', text: 'First' });
    t.signal.abort();
    await expect(iterator.next()).rejects.toMatchObject({ name: 'AbortError' });
    expect(t.body.locked).toBe(false);
  });

  it('cancels and unlocks the reader when the consumer stops early', async () => {
    const t = transport();
    t.source.enqueue(encoder.encode('{"type":"text","text":"Partial"}\n'));
    const iterator = t.iterator();
    await iterator.next();
    await iterator.return?.();
    expect(t.cancel).toHaveBeenCalledOnce();
    expect(t.body.locked).toBe(false);
  });

  it('preserves server errors while cleaning up the stream', async () => {
    const t = transport();
    t.source.enqueue(encoder.encode('{"type":"error","message":"Provider unavailable"}\n'));
    await expect(t.iterator().next()).rejects.toThrow('Provider unavailable');
    expect(t.cancel).toHaveBeenCalledOnce();
    expect(t.body.locked).toBe(false);
  });

  it('still decodes fragmented UTF-8 and the final event without a newline', async () => {
    const t = transport();
    const data = encoder.encode('{"type":"text","text":"café"}');
    const split = data.indexOf(0xc3) + 1;
    t.source.enqueue(data.slice(0, split));
    t.source.enqueue(data.slice(split));
    t.source.close();
    const events: ChatEvent[] = [];
    for await (const event of httpClient.stream([question], t.signal.signal)) events.push(event);
    expect(events).toEqual([{ type: 'text', text: 'café' }]);
    expect(t.body.locked).toBe(false);
  });
});

describe('HTTP chat plan events', () => {
  const course: CourseCardData = {
    id: 'cs216', code: 'CS 216', title: 'Data Structures', term: 'Fall 2026', credits: 1,
    summary: '', description: '', prerequisites: '', sections: [], eligible: true,
  };

  async function events(lines: string[]) {
    const t = transport();
    t.source.enqueue(encoder.encode(lines.join('\n') + '\n'));
    t.source.close();
    const seen: ChatEvent[] = [];
    for await (const event of httpClient.stream([question], t.signal.signal)) seen.push(event);
    return seen;
  }

  it('turns a plan line into a plan event, apart from a courses line', async () => {
    expect(await events([
      JSON.stringify({ type: 'courses', courses: [course] }),
      JSON.stringify({ type: 'plan', courses: [course] }),
    ])).toEqual([
      { type: 'courses', courses: [course] },
      { type: 'plan', courses: [course] },
    ]);
  });

  it('drops a plan line with no courses rather than showing it half-built', async () => {
    expect(await events([
      JSON.stringify({ type: 'plan', courses: [] }),
      JSON.stringify({ type: 'plan' }),
      JSON.stringify({ type: 'plan', courses: 'CS 216' }),
    ])).toEqual([]);
  });
});

describe('HTTP chat profile events', () => {
  const profile = {
    profile_id: 1, name: null, class_year: 'Sophomore', captured_at: '2026-01-01',
    interests: [], majors: [], minors: [], courses: [],
  };

  async function events(lines: string[]) {
    const t = transport();
    t.source.enqueue(encoder.encode(lines.join('\n') + '\n'));
    t.source.close();
    const seen: ChatEvent[] = [];
    for await (const event of httpClient.stream([question], t.signal.signal)) seen.push(event);
    return seen;
  }

  it('turns a profile line into a profile event', async () => {
    expect(await events([JSON.stringify({ type: 'profile', profile })])).toEqual([
      { type: 'profile', profile },
    ]);
  });

  it('drops a profile line with no profile object rather than showing it half-built', async () => {
    expect(await events([
      JSON.stringify({ type: 'profile' }),
      JSON.stringify({ type: 'profile', profile: 'Sophomore' }),
    ])).toEqual([]);
  });
});

describe('HTTP chat course_card and plan_removed events (FR-46/49)', () => {
  const singleCourse: CourseCardData = {
    id: 'cs216', code: 'CS 216', title: 'Data Structures', term: 'Fall 2026', credits: 1,
    summary: '', description: '', prerequisites: '', sections: [], eligible: false, ineligible_reason: 'CS 111 not completed.',
  };

  async function events(lines: string[]) {
    const t = transport();
    t.source.enqueue(encoder.encode(lines.join('\n') + '\n'));
    t.source.close();
    const seen: ChatEvent[] = [];
    for await (const event of httpClient.stream([question], t.signal.signal)) seen.push(event);
    return seen;
  }

  it('turns a course_card line into a course_card event, ineligibility included', async () => {
    expect(await events([JSON.stringify({ type: 'course_card', courses: [singleCourse] })])).toEqual([
      { type: 'course_card', courses: [singleCourse] },
    ]);
  });

  it('drops an empty course_card line rather than showing an empty card', async () => {
    expect(await events([JSON.stringify({ type: 'course_card', courses: [] })])).toEqual([]);
  });

  it('turns a plan_removed line into a plan_removed event', async () => {
    const removed = [{ id: 'cs216', code: 'CS 216' }];
    expect(await events([JSON.stringify({ type: 'plan_removed', courses: removed })])).toEqual([
      { type: 'plan_removed', courses: removed },
    ]);
  });

  it('drops an empty plan_removed line', async () => {
    expect(await events([JSON.stringify({ type: 'plan_removed', courses: [] })])).toEqual([]);
  });
});

describe('HTTP chat history keeps the cards the student can point at', () => {
  const card = (code: string, term: string): CourseCardData => ({
    id: code, code, title: `${code} title`, term, credits: 1, summary: '', description: '', prerequisites: '', sections: [], eligible: true,
  });

  async function body(messages: Message[]) {
    const t = transport();
    t.source.close();
    await t.iterator(messages).next();
    return JSON.parse(t.fetch.mock.calls[0][1]?.body as string);
  }

  async function sent(messages: Message[]) {
    return (await body(messages)).messages;
  }

  it('names the courses shown, attached to the NEXT message rather than the reply itself', async () => {
    const messages = await sent([
      { id: 'u1', role: 'user', content: 'Suggest some courses' },
      {
        id: 'a1', role: 'assistant', content: 'Here are four for each semester.',
        parts: [
          { type: 'text', text: 'Here are four for each semester.' },
          { type: 'courses', courses: [card('AFS 131', 'Fall 2026'), card('ANTH 103', 'Fall 2026')] },
          { type: 'courses', courses: [card('ANTH 106', 'Spring 2027')] },
        ],
      },
      { id: 'u2', role: 'user', content: 'Add these to my plan' },
    ]);
    expect(messages[1].content).toBe('Here are four for each semester.');
    expect(messages[2].content).toBe(
      '(Courses shown: AFS 131: AFS 131 title (Fall 2026); ANTH 103: ANTH 103 title (Fall 2026); ANTH 106: ANTH 106 title (Spring 2027))\n\nAdd these to my plan',
    );
  });

  it('names the courses that went into the plan, attached to the next message', async () => {
    const messages = await sent([
      { id: 'u1', role: 'user', content: 'Add AFS 131' },
      {
        id: 'a1', role: 'assistant', content: 'Added it.',
        parts: [{ type: 'plan', courses: [card('AFS 131', 'Fall 2026')] }, { type: 'text', text: 'Added it.' }],
      },
      { id: 'u2', role: 'user', content: 'Thanks' },
    ]);
    expect(messages[1].content).toBe('Added it.');
    expect(messages[2].content).toBe("(Added to the student's plan: AFS 131: AFS 131 title (Fall 2026))\n\nThanks");
  });

  it('leaves a plain text reply as it was', async () => {
    const messages = await sent([
      { id: 'u1', role: 'user', content: 'Hi' },
      { id: 'a1', role: 'assistant', content: 'Hello!', parts: [{ type: 'text', text: 'Hello!' }] },
      { id: 'u2', role: 'user', content: 'Thanks' },
    ]);
    expect(messages[1].content).toBe('Hello!');
    expect(messages[2].content).toBe('Thanks');
  });

  it('falls back to appending the note to its own reply when there is no later message', async () => {
    const messages = await sent([
      { id: 'u1', role: 'user', content: 'Suggest some courses' },
      {
        id: 'a1', role: 'assistant', content: 'Here you go.',
        parts: [
          { type: 'text', text: 'Here you go.' },
          { type: 'courses', courses: [card('AFS 131', 'Fall 2026')] },
        ],
      },
    ]);
    expect(messages[1].content).toBe('Here you go.\n\nCourses shown: AFS 131: AFS 131 title (Fall 2026)');
  });
});

describe('HTTP chat already_shown — a hard, server-checked dedup list', () => {
  const card = (code: string, term: string, id = code): CourseCardData => ({
    id, code, title: `${code} title`, term, credits: 1, summary: '', description: '', prerequisites: '', sections: [], eligible: true,
  });

  async function body(messages: Message[]) {
    const t = transport();
    t.source.close();
    await t.iterator(messages).next();
    return JSON.parse(t.fetch.mock.calls[0][1]?.body as string);
  }

  it('omits already_shown entirely when nothing has been shown yet', async () => {
    const payload = await body([{ id: 'u1', role: 'user', content: 'Suggest some courses' }]);
    expect(payload.already_shown).toBeUndefined();
  });

  it('collects every course id shown anywhere earlier in the conversation, not just the last reply', async () => {
    const payload = await body([
      { id: 'u1', role: 'user', content: 'Suggest some courses' },
      { id: 'a1', role: 'assistant', content: '', parts: [{ type: 'courses', courses: [card('AFS 131', 'Fall 2026', 'id-afs')] }] },
      { id: 'u2', role: 'user', content: 'More please' },
      { id: 'a2', role: 'assistant', content: '', parts: [{ type: 'courses', courses: [card('ANTH 103', 'Fall 2026', 'id-anth')] }] },
      { id: 'u3', role: 'user', content: 'More please' },
    ]);
    expect(payload.already_shown.sort()).toEqual(['id-afs', 'id-anth']);
  });

  it('falls back to the code when a card has no id, and dedupes repeats', async () => {
    const noId = { ...card('ANTH 103', 'Fall 2026'), id: '' };
    const payload = await body([
      { id: 'u1', role: 'user', content: 'Suggest some courses' },
      { id: 'a1', role: 'assistant', content: '', parts: [{ type: 'courses', courses: [noId, noId] }] },
      { id: 'u2', role: 'user', content: 'More please' },
    ]);
    expect(payload.already_shown).toEqual(['ANTH 103']);
  });
});

it('restored checkpoints recover from 409 using visible history without losing the UI state', async () => {
  const { loadChat, saveTabState } = await import('../session/tabState');
  setToken('restored-session');
  const contextId = '97c5b030-8bd9-4ab9-a357-aa624136464b';
  saveTabState('chat', 'restored-session', { messages: [
    { id: 'first', role: 'user', content: 'Original question' },
    { id: 'reply', role: 'assistant', content: 'Original answer', contextId },
  ], pending: null });
  const restored = loadChat('restored-session')!.messages;
  const request = vi.fn().mockResolvedValueOnce(new Response('', { status: 409 }))
    .mockResolvedValueOnce(new Response('{"type":"text","text":"Recovered answer"}\n'));
  vi.stubGlobal('fetch', request);
  const events = [];
  for await (const event of httpClient.stream([...restored, { id: 'next', role: 'user', content: 'Follow up' }], new AbortController().signal)) events.push(event);
  expect(JSON.parse(request.mock.calls[0][1].body).context_id).toBe(contextId);
  const recovery = JSON.parse(request.mock.calls[1][1].body);
  expect(recovery.context_id).toBeUndefined();
  expect(recovery.messages.map((m: { content: string }) => m.content)).toEqual(['Original question', 'Original answer', 'Follow up']);
  expect(loadChat('restored-session')!.messages).toEqual(restored);
  expect(events).toEqual([{ type: 'text', text: 'Recovered answer' }]);
});

it('sends the stable conversation ID when saved history no longer includes the first question', async () => {
  setToken('stable-id-session');
  const fetch = vi.fn().mockResolvedValue(new Response('{"type":"text","text":"Continued"}\n'));
  vi.stubGlobal('fetch', fetch);
  const messages: Message[] = [
    { id: 'newer-user', role: 'user', content: 'Recent question' },
    { id: 'newer-answer', role: 'assistant', content: 'Recent answer', contextId: 'completed-checkpoint' },
    { id: 'followup', role: 'user', content: 'Next question' },
  ];
  for await (const event of httpClient.stream(messages, new AbortController().signal, 'original-first-user')) void event;
  const payload = JSON.parse(fetch.mock.calls[0][1].body);
  expect(payload.conversation_id).toBe('original-first-user');
  expect(payload.context_id).toBe('completed-checkpoint');
  expect(payload.messages).toEqual([{ role: 'user', content: 'Next question' }]);
});
