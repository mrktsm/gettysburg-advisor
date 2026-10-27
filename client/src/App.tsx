import { useEffect, useRef, useState } from 'react';
import type { CourseRef } from './types/course';
import { AnimatePresence } from 'framer-motion';
import { activityLabel } from './chat/activity';
import { chatClient } from './chat/client';
import { groupIntoTurns } from './chat/turns';
import { useChat } from './chat/useChat';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { WelcomeScreen } from './components/WelcomeScreen';
import { mockClient } from './chat/mockClient';
import { coursePreviewMessages } from './chat/coursePreview';
import { canSummarize, fetchSummary, TOO_LITTLE_MESSAGE } from './chat/summary';
import { SummaryButton } from './components/SummaryButton';
import { SummaryPanel } from './components/SummaryPanel';
import type { Summary } from './types/summary';

/** `?preview=courses` opens a canned conversation with a course list, for working on its design. */
const isCoursePreview = new URLSearchParams(window.location.search).get('preview') === 'courses';

export default function App() {
  const [input, setInput] = useState('');
  // A course from the list attached to the next message (the chip in the composer).
  const [attachment, setAttachment] = useState<CourseRef | null>(null);
  const [composerFocus, setComposerFocus] = useState(0);
  const { messages, status, tool, error, send, stop, retry } = useChat(
    isCoursePreview ? mockClient : chatClient,
    isCoursePreview ? coursePreviewMessages : undefined,
  );

  const [summary, setSummary] = useState<Summary | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const summaryAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => summaryAbortRef.current?.abort(), []);

  const summarize = async () => {
    const controller = new AbortController();
    summaryAbortRef.current = controller;
    setSummarizing(true);
    setSummaryError(null);
    try {
      setSummary(await fetchSummary(messages, controller.signal));
    } catch (caught) {
      if (!controller.signal.aborted) {
        setSummaryError(caught instanceof Error ? caught.message : 'Unable to generate a summary.');
      }
    } finally {
      setSummarizing(false);
    }
  };

  const turns = groupIntoTurns(messages);
  // Shown before the reply starts, and again whenever the assistant pauses mid-reply for a tool.
  const reply = messages[messages.length - 1];
  const replying = reply?.role === 'assistant' && Boolean(reply.parts?.length);
  const activity = status === 'streaming' && (tool || !replying) ? activityLabel(tool) : null;
  const hasStarted = messages.length > 0;
  const title = messages.find((message) => message.role === 'user')?.content ?? '';

  const handleSubmit = (text: string) => {
    send(text, attachment ?? undefined);
    setInput('');
    setAttachment(null);
  };

  const renderComposer = (variant: 'hero' | 'docked', suggestion?: string) => (
    <Composer
      value={input}
      isStreaming={status === 'streaming'}
      placeholder="Ask anything…"
      suggestion={suggestion}
      variant={variant}
      attachment={variant === 'docked' ? attachment : null}
      onRemoveAttachment={() => setAttachment(null)}
      focusKey={composerFocus}
      onChange={setInput}
      onSubmit={handleSubmit}
      onStop={stop}
    />
  );

  return (
    <div className="h-screen w-full overflow-hidden bg-white font-sans text-gburg-ink">
      <main className="relative h-full overflow-hidden bg-white">
        <AnimatePresence initial={false} mode="popLayout">
          {hasStarted ? (
            <Conversation key="conversation" turns={turns} title={title} activity={activity} error={error} onRetry={retry} onAsk={send} onAttach={setAttachment} onFocusComposer={() => setComposerFocus((n) => n + 1)} composer={renderComposer('docked')} />
          ) : (
            <WelcomeScreen
              key="welcome"
              input={input}
              renderComposer={(example) => renderComposer('hero', example)}
            />
          )}
        </AnimatePresence>
        {hasStarted && (
          <SummaryButton
            enabled={status === 'idle' && canSummarize(messages)}
            loading={summarizing}
            hint={status === 'streaming' ? 'Wait for the reply to finish.' : TOO_LITTLE_MESSAGE}
            error={summaryError}
            onClick={summarize}
          />
        )}
        {summary && <SummaryPanel summary={summary} onClose={() => setSummary(null)} />}
      </main>
    </div>
  );
}
