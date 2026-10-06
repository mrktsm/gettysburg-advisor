import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatClient, Message } from '../types';

export type ChatStatus = 'idle' | 'streaming';

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

/**
 * Owns the conversation: sends a message, streams the reply in, and exposes
 * `stop` and `retry`. Swap the backend by passing a different `ChatClient`.
 */
export function useChat(client: ChatClient) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<ChatStatus>('idle');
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
      setMessages([...history, reply]);

      try {
        for await (const delta of client.stream(history, controller.signal)) {
          setMessages((current) =>
            current.map((message) =>
              message.id === reply.id ? { ...message, content: message.content + delta } : message,
            ),
          );
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Something went wrong.');
          // Drop the empty bubble so the conversation doesn't end on a blank reply.
          setMessages((current) => current.filter((message) => message.id !== reply.id || message.content));
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setStatus('idle');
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

  /** Drops the open conversation so a new one can start. */
  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setError(null);
    setStatus('idle');
  }, []);

  /** Replaces the open conversation, for example when a saved session is opened. */
  const load = useCallback((next: Message[]) => {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages(next);
    setError(null);
    setStatus('idle');
  }, []);

  /** Re-sends the last user message, replacing the failed or stopped reply. */
  const retry = useCallback(() => {
    if (abortRef.current) return;

    const lastUserIndex = messagesRef.current.map((message) => message.role).lastIndexOf('user');
    if (lastUserIndex === -1) return;

    void run(messagesRef.current.slice(0, lastUserIndex + 1));
  }, [run]);

  return { messages, status, error, send, stop, retry, clear, load };
}
