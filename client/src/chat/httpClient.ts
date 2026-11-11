import { apiFetch } from '../lib/apiFetch';
import type { ChatClient, ChatEvent, Message } from '../types';
import type { CourseCardData } from '../types/course';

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
  async *stream(messages: Message[], signal: AbortSignal) {
    // UI-only placeholders must never reach the API's nonblank-message validator.
    // Keep course-card-only replies meaningful in the model's text history too.
    let checkpointIndex = -1;
    messages.forEach((message, index) => {
      if (message.role === 'assistant' && message.contextId) checkpointIndex = index;
    });
    const contextId = messages[checkpointIndex]?.contextId;
    const serialize = (items: Message[]) => {
      const history = items.map(({ role, content, about, parts }) => {
        const courses = parts?.flatMap((part) => part.type === 'courses' ? part.courses : []) ?? [];
        const planned = parts?.flatMap((part) => part.type === 'plan' ? part.courses : []) ?? [];
        // The cards are what "these" and "the second one" point at, so the model is told which they were
        // even when the reply also had words, which don't name them. Keep this separate from
        // spoken prose: otherwise recovery after a server restart teaches the model to print
        // "Courses shown: ..." instead of calling the card display tool.
        const refs = (items: typeof courses) => items.map(({ code, title, term }) => ({ code, title, term }));
        const displayHistory = {
          ...(courses.length && { courses_shown: refs(courses) }),
          ...(planned.length && { courses_added_to_plan: refs(planned) }),
        };
        const notes = courses.length || planned.length
          ? `<display_history>\n${JSON.stringify(displayHistory)}\n</display_history>`
          : '';
        const spoken = content.trim() ? content : parts?.flatMap((part) => part.type === 'text' ? [part.text] : []).join('') ?? content;
        const text = [spoken.trim(), notes].filter(Boolean).join('\n\n');
        return { role, content: role === 'assistant' ? (text || spoken).slice(0, 16000) : text || spoken, ...(about && { about }) };
      }).filter((message) => message.role !== 'assistant' || message.content.trim());
      // Recovery after expiry must still fit the API's text-history limits.
      let characters = history.reduce((total, message) => total + message.content.length, 0);
      while (history.length > 1 && (history.length > 50 || characters > 64000)) {
        characters -= history.shift()!.content.length;
      }
      while (history.length > 1 && history[0].role === 'assistant') history.shift();
      return history;
    };
    const send = (reuseContext: boolean) => apiFetch('/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversation_id: messages[0]?.id,
        ...(reuseContext && contextId && { context_id: contextId }),
        messages: serialize(reuseContext && contextId ? messages.slice(checkpointIndex + 1) : messages),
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

  let event: { type?: string; text?: string; message?: string; name?: string; arguments?: unknown; courses?: unknown; context_id?: string };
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
  if (event.type === 'tool' && event.name) {
    const args = event.arguments;
    return {
      type: 'tool',
      name: event.name,
      arguments: typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {},
    };
  }
  if (event.type === 'courses' || event.type === 'plan') {
    // The server builds these from the database; anything else is dropped rather than half-rendered.
    return Array.isArray(event.courses) && event.courses.length > 0
      ? { type: event.type, courses: event.courses as CourseCardData[] }
      : null;
  }
  return event.text ? { type: 'text', text: event.text } : null;
}
