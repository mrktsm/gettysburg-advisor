import type { CourseCardData } from './types/course';

export type Role = 'user' | 'assistant';

export type Message = {
  id: string;
  role: Role;
  content: string;
  /** Courses the assistant chose to show as a course list under its reply. */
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
 * One piece of a streamed reply: text to append, notice that the assistant has
 * started a tool call and is waiting on it, or courses to show under the reply.
 */
export type ChatEvent =
  | { type: 'text'; text: string }
  | ({ type: 'tool' } & ToolCall)
  | { type: 'courses'; courses: CourseCardData[] };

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
