import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent, Message } from '../types';
import type { CourseCardData } from '../types/course';
import { httpClient } from './httpClient';
import { previewPlan } from './coursePreview';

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
  it('sends the current planner and includes applied edits in tool-only history', async () => {
    const t = transport();
    t.source.close();
    const planner = { revision: 4, entries: previewPlan, open: true, term: 'Fall 2026' };
    const history: Message[] = [
      { id: 'before', role: 'user', content: 'Move CS 216' },
      { id: 'receipt', role: 'assistant', content: '', parts: [{ type: 'plan_update', text: 'CS 216 moved to alternatives.' }] },
      question,
    ];
    await httpClient.stream(history, t.signal.signal, planner)[Symbol.asyncIterator]().next();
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
      { role: 'assistant', content: 'Courses shown: CS 216: Data Structures (Fall 2026)' },
      { role: 'user', content: question.content, about },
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
