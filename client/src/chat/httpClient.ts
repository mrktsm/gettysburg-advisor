import { apiFetch } from '../lib/apiFetch';
import type { ChatClient, ChatEvent, Message, PlanRemoval } from '../types';
import { courseListingId, type CourseCardData } from '../types/course';
import type { Profile } from '../session/intake';
import { isPlannerEvent } from '../types/planner';

/**
 * Talks to the Python backend at `POST {VITE_API_URL}/chat`.
 *
 * Sends a conversation ID, the last completed checkpoint, and messages since it.
 * Falls back to visible text history if the server has expired that checkpoint.
 *
 * The response is read as a stream. Two shapes work:
 *   - newline-delimited JSON, one event per line:
 *     `{"type": "text", "text": "Hello"}` to append text, and
 *     `{"type": "tool", "name": "lookup_course", "arguments": {...}}` when the
 *     assistant starts a tool call and is waiting on it, and
 *     `{"type": "courses", "courses": [...]}` with a course list to show
 *   - plain text: whatever arrives is shown as-is
 *
 * A line with `{"type": "error", "message": "..."}` surfaces as an error in the UI.
 */
export const httpClient: ChatClient = {
  async *stream(messages: Message[], signal: AbortSignal, conversationId, planner) {
    // UI-only placeholders must never reach the API's nonblank-message validator.
    // Keep course-card-only replies meaningful in the model's text history too.
    let checkpointIndex = -1;
    messages.forEach((message, index) => {
      if (message.role === 'assistant' && message.contextId) checkpointIndex = index;
    });
    const contextId = messages[checkpointIndex]?.contextId;

    const serialize = (items: Message[]) => {
      const history = items.map(({ role, content, about, parts }) => {
        const spoken = content.trim() ? content : parts?.flatMap((part) => part.type === 'text' ? [part.text] : []).join('') ?? content;
        const updates = parts?.flatMap((part) => part.type === 'plan_update' ? [part.text] : []) ?? [];
        const historyText = [spoken, ...(updates.length ? [`Planner changes: ${updates.join(' ')}`] : [])].filter(Boolean).join('\n');
        return { role, content: historyText, ...(about && { about }) };
      });

      // A note on what a past reply showed/added is attached to the NEXT message
      // instead of baked onto the assistant's own turn — in parentheses, the same
      // framing `services/chat.py` already uses for an attached course, never the
      // model's own voice. Appending it to the assistant's own content instead let
      // the model see its own past replies ending in lines like "Courses shown:
      // ...", and it would sometimes start mimicking that literal format as a
      // reply itself rather than actually calling show_courses.
      items.forEach(({ role, parts }, index) => {
        if (role !== 'assistant') return;
        const courses = parts?.flatMap((part) => part.type === 'courses' ? part.courses : []) ?? [];
        const planned = parts?.flatMap((part) => part.type === 'plan' ? part.courses : []) ?? [];
        const list = (items: typeof courses) => items.map((course) => `${course.code}: ${course.title} (${course.term})`).join('; ');
        // The cards are what "these" and "the second one" point at, so the model is told which they were
        // even when the reply also had words, which don't name them.
        const notes = [courses.length ? `Courses shown: ${list(courses)}` : '', planned.length ? `Added to the student's plan: ${list(planned)}` : '']
          .filter(Boolean).join('\n');
        if (!notes) return;
        const next = history[index + 1];
        if (next) {
          next.content = [`(${notes})`, next.content].filter(Boolean).join('\n\n');
        } else {
          // No later message to attach to — shouldn't normally happen (an
          // assistant entry is always mid-array), but keep the bookkeeping
          // rather than silently dropping it.
          history[index].content = [history[index].content, notes].filter(Boolean).join('\n\n');
        }
      });

      // Clamp every message to the API's own per-message limit before the
      // length-based truncation below, so a note prepended onto a message
      // can never itself push a single entry over that limit.
      const payload = history
        .map((message) => ({ ...message, content: message.content.slice(0, 16000) }))
        .filter((message) => message.role !== 'assistant' || message.content.trim());

      // Recovery after expiry must still fit the API's text-history limits.
      let characters = payload.reduce((total, message) => total + message.content.length, 0);
      while (payload.length > 1 && (payload.length > 50 || characters > 64000)) {
        characters -= payload.shift()!.content.length;
      }
      while (payload.length > 1 && payload[0].role === 'assistant') payload.shift();
      return payload;
    };

    // Every course shown anywhere earlier in this conversation (not just the
    // immediately preceding reply) — a hard, server-enforced "don't show this
    // again" list, on top of the "(Courses shown: ...)" note above. That note
    // is only a hint the model reads; this is checked in the tool dispatch
    // itself, so a repeat is stripped even if the model tries anyway.
    const alreadyShown = [
      ...new Set(
        messages.flatMap((message) => message.parts ?? [])
          .flatMap((part) => (part.type === 'courses' ? part.courses : []))
          .map((course) => courseListingId(course) || course.code),
      ),
    ];

    const send = (reuseContext: boolean) => apiFetch('/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversation_id: conversationId ?? messages[0]?.id,
        ...(reuseContext && contextId && { context_id: contextId }),
        messages: serialize(reuseContext && contextId ? messages.slice(checkpointIndex + 1) : messages),
        ...(planner && { planner }),
        ...(alreadyShown.length > 0 && { already_shown: alreadyShown }),
      }),
      signal,
    });

    let response = await send(true);
    if (response.status === 409 && contextId) {
      await response.body?.cancel();
      signal.throwIfAborted();
      response = await send(false);
    }

    if (!response.ok || !response.body) {
      throw new Error(`Backend returned ${response.status} ${response.statusText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    const cancel = () => reader.cancel().catch(() => { /* The fetch may already be aborted. */ });
    const onAbort = () => { void cancel(); };
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        signal.throwIfAborted();
        if (done) {
          finished = true;
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          signal.throwIfAborted();
          const event = parseLine(line);
          if (event) yield event;
        }
      }

      const last = parseLine(buffer + decoder.decode());
      if (last) yield last;
    } finally {
      signal.removeEventListener('abort', onAbort);
      if (!finished) await cancel();
      reader.releaseLock();
    }
  },
};

function parseLine(line: string): ChatEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  if (!trimmed.startsWith('{')) return { type: 'text', text: line }; // plain-text stream

  let event: { type?: string; text?: string; message?: string; name?: string; arguments?: unknown; courses?: unknown; profile?: unknown; context_id?: string };
  try {
    event = JSON.parse(trimmed);
  } catch {
    return { type: 'text', text: line };
  }

  if (event.type === 'context' && event.context_id) {
    return { type: 'context', context_id: event.context_id };
  }
  if (event.type === 'error') {
    throw new Error(event.message ?? 'The backend reported an error.');
  }
  if (event.type === 'planner') {
    if (!isPlannerEvent(event)) throw new Error('The advisor sent an invalid planner update. Your plan was not changed.');
    return event;
  }
  if (event.type === 'tool' && event.name) {
    const args = event.arguments;
    return {
      type: 'tool',
      name: event.name,
      arguments: typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {},
    };
  }
  if (event.type === 'courses' || event.type === 'course_card' || event.type === 'plan') {
    // The server builds these from the database; anything else is dropped rather than half-rendered.
    return Array.isArray(event.courses) && event.courses.length > 0
      ? { type: event.type, courses: event.courses as CourseCardData[] }
      : null;
  }
  if (event.type === 'plan_removed') {
    // Just enough to match and remove a plan entry — never the full card shape the above carry.
    return Array.isArray(event.courses) && event.courses.length > 0
      ? { type: 'plan_removed', courses: event.courses as PlanRemoval[] }
      : null;
  }
  if (event.type === 'profile') {
    return typeof event.profile === 'object' && event.profile !== null
      ? { type: 'profile', profile: event.profile as Profile }
      : null;
  }
  return event.text ? { type: 'text', text: event.text } : null;
}
