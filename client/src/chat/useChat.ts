import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatClient, Message, ReplyPart, ToolCall } from '../types';
import type { CourseRef } from '../types/course';
import type { Profile } from '../session/intake';
import { getToken } from '../session/tokenStorage';
import { loadChat, saveTabState, type RetentionStatus } from '../session/tabState';

export type ChatStatus = 'idle' | 'streaming';
type ActiveRequest = { controller: AbortController; userId: string; replyId: string };

function hasReply(message: Message) {
  return Boolean(message.content.trim() || message.parts?.some((part) =>
    part.type === 'text' ? part.text.trim() : part.courses.length > 0,
  ));
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

/** Adds streamed text to the reply's last text part, or starts a new part after a course list. */
function appendToReply(message: Message, event: ReplyPart): Message {
  const parts = message.parts ?? [];
  const last = parts[parts.length - 1];
  if (event.type === 'courses' || event.type === 'course_card' || event.type === 'plan' || event.type === 'plan_removed') {
    return { ...message, parts: [...parts, event] };
  }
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
 * `onProfileUpdated`, if given, fires whenever the assistant updates the
 * student's saved profile mid-conversation (the `update_profile` tool's
 * `profile` event) — a side channel, not part of the reply itself, so the
 * caller (typically setting `App.tsx`'s own `profile` state) hears about it
 * immediately rather than only after a reload.
 */
export function useChat(client: ChatClient, initialMessages: Message[] = [], onProfileUpdated?: (profile: Profile) => void, persistSession = false) {
  const [restored] = useState(() => persistSession ? loadChat(getToken()) : null);
  const [messages, setMessages] = useState<Message[]>(restored?.messages ?? initialMessages);
  const [retentionStatus, setRetentionStatus] = useState<RetentionStatus>(restored?.trimmed ? 'trimmed' : 'saved');
  const conversationIdRef = useRef<string | undefined>(restored?.conversationId ?? messages[0]?.id);
  const historyTrimmedRef = useRef(restored?.trimmed ?? false);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [tool, setTool] = useState<ToolCall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const messagesRef = useRef(messages);
  const requestRef = useRef<ActiveRequest | null>(null);

  const saveMessages = useCallback((next: Message[]) => {
    if (!persistSession) return;
    const pending = requestRef.current;
    const result = saveTabState('chat', getToken(), {
      messages: next, pending: pending ? { userId: pending.userId, replyId: pending.replyId } : null,
      conversationId: conversationIdRef.current, trimmed: historyTrimmedRef.current,
    });
    setRetentionStatus(result);
  }, [persistSession]);

  // Keep history and its saved copy current even before React renders.
  const updateMessages = useCallback((update: (current: Message[]) => Message[]) => {
    const next = update(messagesRef.current);
    messagesRef.current = next;
    setMessages(next);
    saveMessages(next);
  }, [saveMessages]);
  const retrySave = useCallback(() => saveMessages(messagesRef.current), [saveMessages]);

  const finish = useCallback((request: ActiveRequest) => {
    if (requestRef.current !== request) return;
    requestRef.current = null;
    updateMessages((current) => current.filter((message) => message.id !== request.replyId || hasReply(message)));
    setStatus('idle');
    setTool(null);
  }, [updateMessages]);

  useEffect(() => () => {
    const request = requestRef.current;
    requestRef.current = null;
    request?.controller.abort();
  }, []);

  const run = useCallback(
    async (history: Message[]) => {
      conversationIdRef.current ??= history[0]?.id;
      const controller = new AbortController();
      const reply: Message = { id: newId(), role: 'assistant', content: '' };
      const request = { controller, userId: history[history.length - 1].id, replyId: reply.id };
      requestRef.current = request;

      setError(null);
      setStatus('streaming');
      setTool(null);
      updateMessages(() => [...history, reply]);

      try {
        for await (const event of client.stream(history.filter((message) => !message.cancelled), controller.signal, conversationIdRef.current)) {
          if (controller.signal.aborted || requestRef.current !== request) break;
          if (event.type === 'context') {
            updateMessages((current) => current.map((message) =>
              message.id === reply.id ? { ...message, contextId: event.context_id } : message,
            ));
            continue;
          }
          if (event.type === 'tool') {
            setTool({ name: event.name, arguments: event.arguments });
            continue;
          }
          if (event.type === 'profile') {
            onProfileUpdated?.(event.profile);
            continue;
          }

          // Words or a course list mean the waiting is over, whatever it was waiting on.
          setTool(null);
          updateMessages((current) =>
            current.map((message) => (message.id === reply.id ? appendToReply(message, event) : message)),
          );
        }
      } catch (cause) {
        if (!controller.signal.aborted && requestRef.current === request) {
          setError(cause instanceof Error ? cause.message : 'Something went wrong.');
        }
      } finally {
        finish(request);
      }
    },
    [client, finish, updateMessages, onProfileUpdated],
  );

  const send = useCallback(
    (text: string, about?: CourseRef, options?: { silent?: boolean }) => {
      const content = text.trim();
      if (!content || requestRef.current) return;

      void run([...messagesRef.current, {
        id: newId(), role: 'user', content, ...(about && { about }), ...(options?.silent && { silent: true }),
      }]);
    },
    [run],
  );

  /** Keeps the stopped turn visible without carrying its request into later replies. */
  const stop = useCallback(() => {
    const request = requestRef.current;
    if (!request) return;
    request.controller.abort();
    updateMessages((current) => current.map((message) =>
      message.id === request.userId || message.id === request.replyId
        ? { ...message, cancelled: true }
        : message,
    ));
    finish(request);
  }, [finish, updateMessages]);

  /** Re-sends the last user message, replacing the failed or stopped reply. */
  const retry = useCallback(() => {
    if (requestRef.current) return;

    const lastUserIndex = messagesRef.current.map((message) => message.role).lastIndexOf('user');
    if (lastUserIndex === -1) return;

    const history = messagesRef.current.slice(0, lastUserIndex + 1).map((message, index) =>
      index === lastUserIndex ? { ...message, cancelled: false } : message,
    );
    void run(history);
  }, [run]);

  /** Branches from the edited question, dropping its old reply and all later turns. */
  const edit = useCallback((id: string, text: string) => {
    const content = text.trim();
    if (!content || requestRef.current) return;
    const index = messagesRef.current.findIndex((message) => message.id === id && message.role === 'user');
    if (index === -1) return;
    const message = messagesRef.current[index];
    void run([
      ...messagesRef.current.slice(0, index),
      { ...message, content, cancelled: false },
    ]);
  }, [run]);

  const reset = useCallback(() => {
    const request = requestRef.current;
    requestRef.current = null;
    request?.controller.abort();
    conversationIdRef.current = undefined;
    historyTrimmedRef.current = false;
    updateMessages(() => []);
    setRetentionStatus('saved');
    setStatus('idle');
    setTool(null);
    setError(null);
  }, [updateMessages]);

  return { messages, status, tool, error, send, stop, retry, edit, reset, retentionStatus, retrySave };
}
