import type { CourseCardData, CourseRef } from './types/course';
import type { Profile } from './session/intake';

export type Role = 'user' | 'assistant';

/**
 * A stretch of an assistant reply, in the order it streamed: text, a course list, or courses the
 * advisor put in the student's plan because they asked it to.
 */
export type ReplyPart =
  | { type: 'text'; text: string }
  | { type: 'courses'; courses: CourseCardData[] }
  | { type: 'plan'; courses: CourseCardData[] };

export type Message = {
  id: string;
  role: Role;
  /** Stopped turns remain visible but are excluded from future model requests. */
  cancelled?: boolean;
  /** Server checkpoint after a completed reply; tool evidence stays on the server. */
  contextId?: string;
  /** All of the message's text, which is what gets sent back as history. */
  content: string;
  /** An assistant reply as it streamed, so a course list sits between the text around it. */
  parts?: ReplyPart[];
  /** A student message asked with a course from the list attached. */
  about?: CourseRef;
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
 * started a tool call and is waiting on it, courses to show under the reply, courses to put
 * in the student's plan, or the student's profile after the assistant updated it (a side
 * channel, not part of the reply itself — `useChat` hands this straight to a callback
 * rather than appending it to any message).
 */
export type ChatEvent =
  | { type: 'context'; context_id: string }
  | { type: 'text'; text: string }
  | ({ type: 'tool' } & ToolCall)
  | { type: 'courses'; courses: CourseCardData[] }
  | { type: 'plan'; courses: CourseCardData[] }
  | { type: 'profile'; profile: Profile };

/**
 * The seam between the UI and the backend.
 *
 * `stream` yields the assistant reply in pieces as they arrive; the UI appends each
 * piece and animates the new words. Implementations live in `src/chat/`:
 * `mockClient` (canned replies) and `httpClient` (the Python backend).
 */
export type ChatClient = {
  stream(messages: Message[], signal: AbortSignal, conversationId?: string): AsyncIterable<ChatEvent>;
};
