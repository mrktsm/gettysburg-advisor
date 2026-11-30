import type { CourseCardData } from './types/course';

export type Role = 'user' | 'assistant';

export type Message = {
  id: string;
  role: Role;
  content: string;
  courses?: CourseCardData[];
};

/** A user message with the assistant reply to it, if there is one yet. */
export type Turn = {
  user: Message;
  assistant?: Message;
};

/** A tool the assistant is running, with the arguments it chose. */
export type ToolCall = {
  name: string;
  arguments: Record<string, unknown>;
};

/**
 * One piece of a streamed reply: either text to append, or notice that the
 * assistant has started a tool call and is waiting on it.
 */
export type ChatEvent =
  | { type: 'text'; text: string }
  | ({ type: 'tool' } & ToolCall);

/**
 * The seam between the UI and the backend.
 *
 * `stream` yields the assistant reply in pieces as they arrive; the UI appends each
 * piece and animates the new words. Implementations live in `src/chat/`:
 * `mockClient` (canned replies) and `httpClient` (the Python backend).
 */
export type ChatClient = {
  stream(messages: Message[], signal: AbortSignal): AsyncIterable<ChatEvent>;
};
