// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatClient, ChatEvent, Message } from '../types';
import { isPlannerEvent, type PlannerEvent, type PlannerSnapshot } from '../types/planner';
import { previewPlan } from './coursePreview';
import { useChat } from './useChat';
import { usePlanner } from './usePlanner';

afterEach(cleanup);
const entries = previewPlan.filter((entry) => entry.course.term === 'Fall 2026');
const update = (state: PlannerSnapshot): PlannerEvent => ({
  type: 'planner', baseRevision: state.revision, message: 'CS 216 moved to alternatives.',
  planner: { ...state, revision: state.revision + 1, open: true,
    entries: state.entries.map((entry, i) => i === 0 ? { ...entry, slot: 'alternative' } : entry) },
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

function controlledClient(tracePlanner?: boolean) {
  const requests: { history: Message[]; planner?: PlannerSnapshot; signal: AbortSignal; next: ReturnType<typeof deferred<ChatEvent | undefined>> }[] = [];
  const client: ChatClient = {
    async *stream(history, signal, _conversationId, planner) {
      const request = { history, signal, planner, next: deferred<ChatEvent | undefined>() };
      requests.push(request);
      while (true) {
        const event = await request.next.promise;
        request.next = deferred<ChatEvent | undefined>();
        if (!event) return;
        yield event;
      }
    },
  };
  const useTest = () => {
    const planner = usePlanner(entries, true, 'Fall 2026');
    const chat = useChat(client, [], undefined, false, { getPlanner: planner.getSnapshot, onPlanner: planner.apply }, tracePlanner);
    return { planner, chat };
  };
  return { requests, useTest };
}

describe('shared planner and chat', () => {
  it('records every step of a planner reply and attaches success only after applying the update', async () => {
    const { requests, useTest } = controlledClient();
    const { result } = renderHook(useTest);
    act(() => result.current.chat.send('Move CS 216'));
    await act(async () => requests[0].next.resolve({ type: 'tool', name: 'get_plan', arguments: {} }));
    await act(async () => requests[0].next.resolve({ type: 'tool', name: 'move_in_plan', arguments: { course_id: entries[0].course.id, slot: 'alternative' } }));
    let trace = result.current.chat.messages.at(-1)!.activity!;
    expect(trace.steps.map((step) => step.status)).toEqual(['done', 'running']);
    expect(trace.steps.every((step) => step.result === undefined)).toBe(true);
    const event = update(requests[0].planner!);
    await act(async () => requests[0].next.resolve(event));
    expect(result.current.chat.messages.at(-1)?.activity?.steps[1].result).toBe(event.message);
    await act(async () => requests[0].next.resolve({ type: 'tool', name: 'hide_plan', arguments: {} }));
    await act(async () => requests[0].next.resolve({ ...event, baseRevision: 1, announce: false, message: 'Planner closed.', planner: { ...event.planner, revision: 2, open: false } }));
    await act(async () => requests[0].next.resolve({ type: 'text', text: 'Kept it as a backup.' }));
    await act(async () => requests[0].next.resolve(undefined));
    trace = result.current.chat.messages.at(-1)!.activity!;
    expect(trace.steps.map((step) => step.name)).toEqual(['get_plan', 'move_in_plan', 'hide_plan']);
    expect(trace.outcome).toBe('done');
    expect(trace.endedAt).toBeGreaterThanOrEqual(trace.startedAt);
  });

  it('does not present a stale edit as successful in the activity tree', async () => {
    const { requests, useTest } = controlledClient(true);
    const { result } = renderHook(useTest);
    act(() => result.current.chat.send('Move CS 216'));
    await act(async () => requests[0].next.resolve({ type: 'tool', name: 'move_in_plan', arguments: { course_id: entries[0].course.id, slot: 'alternative' } }));
    const stale = update(requests[0].planner!);
    act(() => result.current.planner.setPlan((current) => current.slice(1)));
    await act(async () => requests[0].next.resolve(stale));
    const reply = result.current.chat.messages.at(-1)!;
    expect(reply.activity?.outcome).toBe('error');
    expect(reply.activity?.steps[0]).toMatchObject({ status: 'error' });
    expect(reply.activity?.steps[0].result).toBeUndefined();
    expect(reply.parts).toBeUndefined();
    expect(result.current.chat.error).toContain('Your plan changed');
  });

  it('keeps stopped activity inspectable and ignores late tool events', async () => {
    const { requests, useTest } = controlledClient(true);
    const { result } = renderHook(useTest);
    act(() => result.current.chat.send('Check my plan'));
    await act(async () => requests[0].next.resolve({ type: 'tool', name: 'get_plan', arguments: {} }));
    act(() => result.current.chat.stop());
    const stopped = result.current.chat.messages.at(-1)!;
    expect(stopped.cancelled).toBe(true);
    expect(stopped.activity?.outcome).toBe('stopped');
    expect(stopped.activity?.steps[0].status).toBe('stopped');
    await act(async () => requests[0].next.resolve({ type: 'tool', name: 'remove_from_plan', arguments: { course_id: 'nope' } }));
    expect(result.current.chat.messages.at(-1)?.activity?.steps).toHaveLength(1);
  });

  it('sends manual edits, applies consecutive revisions, and records only applied edits', async () => {
    const { requests, useTest } = controlledClient();
    const { result } = renderHook(useTest);
    act(() => {
      result.current.planner.setPlan((current) => current.slice(0, 2));
      result.current.chat.send('Move CS 216 to alternatives');
    });
    expect(requests[0].planner?.entries).toHaveLength(2);
    expect(requests[0].planner?.revision).toBe(1);
    const first = update(requests[0].planner!);
    await act(async () => requests[0].next.resolve(first));
    expect(result.current.planner.snapshot.entries[0].slot).toBe('alternative');
    expect(result.current.chat.messages.at(-1)?.parts).toEqual([{ type: 'plan_update', text: first.message }]);
    const second: PlannerEvent = { ...first, baseRevision: 2, message: 'Planner closed.', announce: false, planner: { ...first.planner, open: false, revision: 3 } };
    await act(async () => requests[0].next.resolve(second));
    await act(async () => requests[0].next.resolve(undefined));
    expect(result.current.planner.snapshot.open).toBe(false);
    expect(result.current.chat.messages.at(-1)?.parts).toHaveLength(1);
    expect(result.current.chat.status).toBe('idle');
  });

  it('never overwrites manual changes made while the model was thinking', async () => {
    const { requests, useTest } = controlledClient();
    const { result } = renderHook(useTest);
    act(() => result.current.chat.send('Move a course'));
    const stale = update(requests[0].planner!);
    act(() => result.current.planner.setPlan((current) => current.slice(1)));
    await act(async () => requests[0].next.resolve(stale));
    expect(result.current.planner.snapshot.entries.map((entry) => entry.course.id)).not.toContain(entries[0].course.id);
    expect(result.current.chat.error).toContain('Your plan changed');
    expect(result.current.chat.messages).toHaveLength(1); // No false success receipt.
    expect(result.current.chat.status).toBe('idle');
  });

  it('ignores late planner events after stop and retries from the actual plan', async () => {
    const { requests, useTest } = controlledClient();
    const { result } = renderHook(useTest);
    act(() => result.current.chat.send('Move a course'));
    const first = update(requests[0].planner!);
    await act(async () => requests[0].next.resolve(first));
    act(() => {
      result.current.chat.stop();
      result.current.chat.retry();
    });
    expect(result.current.planner.snapshot.revision).toBe(1);
    expect(requests[1].planner?.entries[0].slot).toBe('alternative');
    await act(async () => requests[0].next.resolve({ ...first, baseRevision: 1, planner: { ...first.planner, entries: [], revision: 2 } }));
    expect(result.current.planner.snapshot.entries).toHaveLength(entries.length);
    expect(result.current.chat.status).toBe('streaming');
    await act(async () => requests[1].next.resolve(undefined));
  });

  it('retains receipts if the provider fails after a successful edit', async () => {
    const client: ChatClient = {
      async *stream(_messages, _signal, _conversationId, planner) {
        yield update(planner!);
        throw new Error('Provider unavailable');
      },
    };
    const { result } = renderHook(() => {
      const planner = usePlanner(entries, false, 'Fall 2026');
      return { planner, chat: useChat(client, [], undefined, false, { getPlanner: planner.getSnapshot, onPlanner: planner.apply }) };
    });
    await act(async () => result.current.chat.send('Move a course'));
    expect(result.current.planner.snapshot.entries[0].slot).toBe('alternative');
    expect(result.current.chat.messages.at(-1)?.parts?.[0].type).toBe('plan_update');
    expect(result.current.chat.error).toBe('Provider unavailable');
  });

  it('rejects duplicate events and clears plan state at session reset', () => {
    const { result } = renderHook(() => usePlanner(entries, true, 'Fall 2026'));
    const event = update(result.current.getSnapshot());
    act(() => result.current.apply(event));
    expect(() => result.current.apply(event)).toThrow('Your plan changed');
    act(() => result.current.reset());
    expect(result.current.getSnapshot()).toEqual({ revision: 0, entries: [], term: null, open: false });
  });
});

it('validates planner events before they can affect the UI', () => {
  const event = update({ revision: 0, entries, term: 'Fall 2026', open: true });
  expect(isPlannerEvent(event)).toBe(true);
  expect(isPlannerEvent({ ...event, baseRevision: -1 })).toBe(false);
  expect(isPlannerEvent({ ...event, planner: { ...event.planner, revision: 9 } })).toBe(false);
  expect(isPlannerEvent({ ...event, planner: { ...event.planner, entries: [...entries, entries[0]] } })).toBe(false);
  expect(isPlannerEvent({ ...event, planner: { ...event.planner, entries: [{ ...entries[0], section: 'invented' }] } })).toBe(false);
});
