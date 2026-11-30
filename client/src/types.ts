import type { CourseCardData, CourseRef } from './types/course';
import type { PlannerEvent, PlannerSnapshot } from './types/planner';

export type Role = 'user' | 'assistant';

/** A stretch of an assistant reply, in the order it streamed: text, or a course list. */
export type ReplyPart = { type: 'text'; text: string } | { type: 'courses'; courses: CourseCardData[] }
  | { type: 'plan_update'; text: string };

export type Message = {
  id: string;
  role: Role;
  /** Stopped turns remain visible but are excluded from future model requests. */
  cancelled?: boolean;
  /** All of the message's text, which is what gets sent back as history. */
  content: string;
  /** An assistant reply as it streamed, so a course list sits between the text around it. */
  parts?: ReplyPart[];
  /** Actual planner tool calls for the optional compact activity experiment. */
  activity?: ActivityTrace;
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

export type ActivityStep = ToolCall & {
  id: string;
  status: 'running' | 'done' | 'stopped' | 'error';
  /** Only present after a planner edit was actually applied in this browser. */
  result?: string;
};

export type ActivityTrace = {
  steps: ActivityStep[];
  startedAt: number;
  endedAt?: number;
  outcome?: 'done' | 'stopped' | 'error';
};

/**
 * One piece of a streamed reply: text to append, notice that the assistant has
 * started a tool call and is waiting on it, or courses to show under the reply.
 */
export type ChatEvent =
  | { type: 'text'; text: string }
  | ({ type: 'tool' } & ToolCall)
  | PlannerEvent
  | { type: 'courses'; courses: CourseCardData[] };

/**
 * The seam between the UI and the backend.
 *
 * `stream` yields the assistant reply in pieces as they arrive; the UI appends each
 * piece and animates the new words. Implementations live in `src/chat/`:
 * `mockClient` (canned replies) and `httpClient` (the Python backend).
 */
export type ChatClient = {
  stream(messages: Message[], signal: AbortSignal, planner?: PlannerSnapshot): AsyncIterable<ChatEvent>;
};
