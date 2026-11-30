import type { CourseCardData, CourseRef } from './types/course';
import type { PlannerEvent, PlannerSnapshot } from './types/planner';
import type { Profile } from './session/intake';

export type Role = 'user' | 'assistant';

/** A course named for removal — just enough to match and remove a plan entry, never full card detail. */
export type PlanRemoval = { id: string; code: string };

/**
 * A stretch of an assistant reply, in the order it streamed: text, a course list, a single
 * standalone course card, courses the advisor put in the student's plan because they asked it
 * to, or courses the advisor took back out of it.
 */
export type ReplyPart =
  | { type: 'text'; text: string }
  | { type: 'courses'; courses: CourseCardData[] }
  | { type: 'course_card'; courses: CourseCardData[] }
  | { type: 'plan'; courses: CourseCardData[] }
  | { type: 'plan_removed'; courses: PlanRemoval[] }
  | { type: 'plan_update'; text: string };

export type Message = {
  id: string;
  role: Role;
  /** Stopped turns remain visible but are excluded from future model requests. */
  cancelled?: boolean;
  /** A mechanical follow-up the student didn't type themselves (e.g. the My Profile
   * panel's close-triggered nudge) — sent to the model exactly like any other message,
   * but its own bubble isn't shown. The assistant's own reply still shows normally. */
  silent?: boolean;
  /** Server checkpoint after a completed reply; tool evidence stays on the server. */
  contextId?: string;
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
 * started a tool call and is waiting on it, courses to show under the reply, courses to put
 * in the student's plan, or the student's profile after the assistant updated it (a side
 * channel, not part of the reply itself — `useChat` hands this straight to a callback
 * rather than appending it to any message).
 */
export type ChatEvent =
  | { type: 'context'; context_id: string }
  | { type: 'text'; text: string }
  | ({ type: 'tool' } & ToolCall)
  | PlannerEvent
  | { type: 'courses'; courses: CourseCardData[] }
  | { type: 'course_card'; courses: CourseCardData[] }
  | { type: 'plan'; courses: CourseCardData[] }
  | { type: 'plan_removed'; courses: PlanRemoval[] }
  | { type: 'profile'; profile: Profile };

/**
 * The seam between the UI and the backend.
 *
 * `stream` yields the assistant reply in pieces as they arrive; the UI appends each
 * piece and animates the new words. Implementations live in `src/chat/`:
 * `mockClient` (canned replies) and `httpClient` (the Python backend).
 */
export type ChatClient = {
  stream(messages: Message[], signal: AbortSignal, conversationId?: string, planner?: PlannerSnapshot): AsyncIterable<ChatEvent>;
};
