import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatClient, Message, ToolCall } from '../types';

export type ChatStatus = 'idle' | 'streaming';

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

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

          if (event.type === 'courses') {
            const { courses } = event;
            setMessages((current) =>
              current.map((message) => (message.id === reply.id ? { ...message, courses } : message)),
            );
            continue;
          }

          // The first words mean the waiting is over, whatever it was waiting on.
          setTool(null);
          setMessages((current) =>
            current.map((message) =>
              message.id === reply.id ? { ...message, content: message.content + event.text } : message,
            ),
          );
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Something went wrong.');
          // Drop the empty bubble so the conversation doesn't end on a blank reply.
          setMessages((current) =>
            current.filter((message) => message.id !== reply.id || message.content || message.courses),
          );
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
    (text: string) => {
      const content = text.trim();
      if (!content || abortRef.current) return;

      void run([...messagesRef.current, { id: newId(), role: 'user', content }]);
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
