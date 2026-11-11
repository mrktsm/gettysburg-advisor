import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent, Message } from '../types';
import type { CourseCardData } from '../types/course';
import { httpClient } from './httpClient';
import { onSessionExpired } from '../session/sessionEvents';

const question: Message = { id: 'user', role: 'user', content: 'What about this course?' };
const encoder = new TextEncoder();

function transport() {
  let source!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller; }, cancel });
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(body));
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController();
  const iterator = (messages: Message[] = [question]) => httpClient.stream(messages, signal.signal)[Symbol.asyncIterator]();
  return { body, source, cancel, fetch, signal, iterator };
}

afterEach(() => vi.unstubAllGlobals());

describe('HTTP chat cancellation and history', () => {
  it('sends no empty assistant history and summarizes course-card-only replies', async () => {
    const t = transport();
    t.source.close();
    const course: CourseCardData = {
      id: 'cs216', code: 'CS 216', title: 'Data Structures', term: 'Fall 2026', credits: 1,
      summary: '', description: '', prerequisites: '', sections: [],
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
      { role: 'assistant', content: '<display_history>\n' + JSON.stringify({ courses_shown: [about] }) + '\n</display_history>' },
      { role: 'user', content: question.content, about },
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

  it('recovers card history after a 409 and keeps the regenerated cards interactive', async () => {
    const course: CourseCardData = {
      id: 'violin', code: 'MUSIC 129VN', title: 'Applied Violin', term: 'Fall 2026', credits: 0.25,
      summary: '', description: '', prerequisites: '', sections: [],
    };
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response('', { status: 409 }))
      .mockResolvedValueOnce(new Response([
        JSON.stringify({ type: 'text', text: 'Here is a violin lesson for your semester.' }),
        JSON.stringify({ type: 'courses', courses: [course] }),
        JSON.stringify({ type: 'context', context_id: 'recovered' }),
      ].join('\n')));
    vi.stubGlobal('fetch', fetch);
    const messages: Message[] = [
      { id: 'first', role: 'user', content: 'Recommend a music class for Fall 2026' },
      { id: 'reply', role: 'assistant', content: '', contextId: 'expired', parts: [{ type: 'courses', courses: [course] }] },
      { id: 'edit', role: 'user', content: 'I want to take a violin class' },
    ];
    const events: ChatEvent[] = [];
    for await (const event of httpClient.stream(messages, new AbortController().signal)) events.push(event);
    const payload = JSON.parse(fetch.mock.calls[1][1]?.body as string);
    expect(payload.context_id).toBeUndefined();
    expect(payload.messages[1].content).toContain('<display_history>');
    expect(payload.messages[1].content).not.toContain('Courses shown:');
    expect(payload.messages[1].content).toContain('MUSIC 129VN');
    expect(events).toEqual([
      { type: 'text', text: 'Here is a violin lesson for your semester.' },
      { type: 'courses', courses: [course] },
      { type: 'context', context_id: 'recovered' },
    ]);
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
    summary: '', description: '', prerequisites: '', sections: [],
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

describe('HTTP chat history keeps the cards the student can point at', () => {
  const card = (code: string, term: string): CourseCardData => ({
    id: code, code, title: `${code} title`, term, credits: 1, summary: '', description: '', prerequisites: '', sections: [],
  });

  async function sent(messages: Message[]) {
    const t = transport();
    t.source.close();
    await t.iterator(messages).next();
    return JSON.parse(t.fetch.mock.calls[0][1]?.body as string).messages;
  }

  it('names the courses shown even when the reply also had words', async () => {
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
    const [spoken, metadata] = messages[1].content.split('\n\n');
    expect(spoken).toBe('Here are four for each semester.');
    expect(JSON.parse(metadata.replace('<display_history>\n', '').replace('\n</display_history>', ''))).toEqual({
      courses_shown: [
        { code: 'AFS 131', title: 'AFS 131 title', term: 'Fall 2026' },
        { code: 'ANTH 103', title: 'ANTH 103 title', term: 'Fall 2026' },
        { code: 'ANTH 106', title: 'ANTH 106 title', term: 'Spring 2027' },
      ],
    });
  });

  it('names the courses that went into the plan', async () => {
    const messages = await sent([
      { id: 'u1', role: 'user', content: 'Add AFS 131' },
      {
        id: 'a1', role: 'assistant', content: 'Added it.',
        parts: [{ type: 'plan', courses: [card('AFS 131', 'Fall 2026')] }, { type: 'text', text: 'Added it.' }],
      },
      { id: 'u2', role: 'user', content: 'Thanks' },
    ]);
    expect(messages[1].content).toBe('Added it.\n\n<display_history>\n' + JSON.stringify({
      courses_added_to_plan: [{ code: 'AFS 131', title: 'AFS 131 title', term: 'Fall 2026' }],
    }) + '\n</display_history>');
  });

  it('leaves a plain text reply as it was', async () => {
    const messages = await sent([
      { id: 'u1', role: 'user', content: 'Hi' },
      { id: 'a1', role: 'assistant', content: 'Hello!', parts: [{ type: 'text', text: 'Hello!' }] },
      { id: 'u2', role: 'user', content: 'Thanks' },
    ]);
    expect(messages[1].content).toBe('Hello!');
  });
});
