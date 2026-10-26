import { useState } from 'react';
import type { CourseRef } from './types/course';
import { AnimatePresence } from 'framer-motion';
import { activityLabel } from './chat/activity';
import { chatClient } from './chat/client';
import { groupIntoTurns } from './chat/turns';
import { useChat } from './chat/useChat';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { WelcomeScreen } from './components/WelcomeScreen';
import { PrivacyGate } from './components/PrivacyNotice';
import { mockClient } from './chat/mockClient';
import { coursePreviewMessages } from './chat/coursePreview';
import { USING_MOCK_BACKEND } from './config';

/** `?preview=courses` opens a canned conversation with a course list, for working on its design. */
const isCoursePreview = new URLSearchParams(window.location.search).get('preview') === 'courses';
// Neither a real backend to open a session against, so the privacy-notice gate is skipped.
const privacyGateEnabled = !USING_MOCK_BACKEND && !isCoursePreview;

export default function App() {
  const [input, setInput] = useState('');
  // A course from the list attached to the next message (the chip in the composer).
  const [attachment, setAttachment] = useState<CourseRef | null>(null);
  const [composerFocus, setComposerFocus] = useState(0);
  const { messages, status, tool, error, send, stop, retry } = useChat(
    isCoursePreview ? mockClient : chatClient,
    isCoursePreview ? coursePreviewMessages : undefined,
  );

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
    <PrivacyGate enabled={privacyGateEnabled}>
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
        </main>
      </div>
    </PrivacyGate>
  );
}
