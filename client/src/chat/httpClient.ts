import { apiFetch } from '../lib/apiFetch';
import type { ChatClient, ChatEvent, Message } from '../types';
import type { CourseCardData } from '../types/course';

/**
 * Talks to the Python backend at `POST {VITE_API_URL}/chat`.
 *
 * Request body: `{ "messages": [{ "role": "user", "content": "...", "about"?: {code, title, term} }] }`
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
    const response = await apiFetch('/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: messages.map(({ role, content, about }) => ({ role, content, ...(about && { about }) })),
      }),
      signal,
    });

    if (!response.ok || !response.body) {
      throw new Error(`Backend returned ${response.status} ${response.statusText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const event = parseLine(line);
        if (event) yield event;
      }
    }

    const last = parseLine(buffer);
    if (last) yield last;
  },
};

function parseLine(line: string): ChatEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  if (!trimmed.startsWith('{')) return { type: 'text', text: line }; // plain-text stream

  let event: { type?: string; text?: string; message?: string; name?: string; arguments?: unknown; courses?: unknown };
  try {
    event = JSON.parse(trimmed);
  } catch {
    return { type: 'text', text: line };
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
  if (event.type === 'courses') {
    // The server builds these from the database; anything else is dropped rather than half-rendered.
    return Array.isArray(event.courses) && event.courses.length > 0
      ? { type: 'courses', courses: event.courses as CourseCardData[] }
      : null;
  }
  return event.text ? { type: 'text', text: event.text } : null;
}
