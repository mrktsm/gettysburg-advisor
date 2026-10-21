import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatClient, Message, ReplyPart, ToolCall } from '../types';
import type { CourseRef } from '../types/course';

export type ChatStatus = 'idle' | 'streaming';

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

/** Adds streamed text to the reply's last text part, or starts a new part after a course list. */
function appendToReply(message: Message, event: ReplyPart): Message {
  const parts = message.parts ?? [];
  const last = parts[parts.length - 1];
  if (event.type === 'courses') return { ...message, parts: [...parts, event] };
  return {
    ...message,
    content: message.content + event.text,
    parts:
      last?.type === 'text'
        ? [...parts.slice(0, -1), { type: 'text', text: last.text + event.text }]
        : [...parts, { type: 'text', text: event.text }],
  };
}

/**
 * Owns the conversation: sends a message, streams the reply in, and exposes
 * `stop` and `retry`. Swap the backend by passing a different `ChatClient`.
 */
export function useChat(client: ChatClient, initialMessages: Message[] = []) {
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [tool, setTool] = useState<ToolCall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const messagesRef = useRef(messages);
  const abortRef = useRef<AbortController | null>(null);

  messagesRef.current = messages;

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = useCallback(
    async (history: Message[]) => {
      const controller = new AbortController();
      abortRef.current = controller;
      const reply: Message = { id: newId(), role: 'assistant', content: '' };

      setError(null);
      setStatus('streaming');
      setTool(null);
      setMessages([...history, reply]);

      try {
        for await (const event of client.stream(history, controller.signal)) {
          if (event.type === 'tool') {
            setTool({ name: event.name, arguments: event.arguments });
            continue;
          }

          // Words or a course list mean the waiting is over, whatever it was waiting on.
          setTool(null);
          setMessages((current) =>
            current.map((message) => (message.id === reply.id ? appendToReply(message, event) : message)),
          );
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Something went wrong.');
          // Drop the empty bubble so the conversation doesn't end on a blank reply.
          setMessages((current) => current.filter((message) => message.id !== reply.id || message.parts?.length));
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setStatus('idle');
          setTool(null);
        }
      }
    },
    [client],
  );

  const send = useCallback(
    (text: string, about?: CourseRef) => {
      const content = text.trim();
      if (!content || abortRef.current) return;

      void run([...messagesRef.current, { id: newId(), role: 'user', content, ...(about && { about }) }]);
    },
    [run],
  );

  /** Stops the stream and keeps whatever has arrived so far. */
  const stop = useCallback(() => abortRef.current?.abort(), []);

  /** Re-sends the last user message, replacing the failed or stopped reply. */
  const retry = useCallback(() => {
    if (abortRef.current) return;

    const lastUserIndex = messagesRef.current.map((message) => message.role).lastIndexOf('user');
    if (lastUserIndex === -1) return;

    void run(messagesRef.current.slice(0, lastUserIndex + 1));
  }, [run]);

  return { messages, status, tool, error, send, stop, retry };
}
