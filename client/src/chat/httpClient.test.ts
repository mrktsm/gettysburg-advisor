// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent, Message } from '../types';
import type { CourseCardData } from '../types/course';
import { httpClient } from './httpClient';
import { setToken } from '../session/tokenStorage';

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
      {
        role: 'user',
        content: '(Courses shown: CS 216: Data Structures (Fall 2026))\n\n' + question.content,
        about,
      },
    ]);
    expect(t.body.locked).toBe(false);
    expect(t.cancel).not.toHaveBeenCalled();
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

describe('HTTP chat history keeps the cards the student can point at', () => {
  const card = (code: string, term: string): CourseCardData => ({
    id: code, code, title: `${code} title`, term, credits: 1, summary: '', description: '', prerequisites: '', sections: [],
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
    id, code, title: `${code} title`, term, credits: 1, summary: '', description: '', prerequisites: '', sections: [],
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
