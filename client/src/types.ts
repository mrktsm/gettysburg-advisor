export type Role = 'user' | 'assistant';

export type Message = {
  id: string;
  role: Role;
  content: string;
};

/** A user message with the assistant reply to it, if there is one yet. */
export type Turn = {
  user: Message;
  assistant?: Message;
};

/**
 * The seam between the UI and the backend.
 *
 * `stream` yields the assistant reply in pieces as they arrive; the UI appends each
 * piece and animates the new words. Implementations live in `src/chat/`:
 * `mockClient` (canned replies) and `httpClient` (the Python backend).
 */
export type ChatClient = {
  stream(messages: Message[], signal: AbortSignal): AsyncIterable<string>;
};
