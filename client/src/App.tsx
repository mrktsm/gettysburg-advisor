import { useState } from 'react';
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

const isCoursePreview = new URLSearchParams(window.location.search).get('preview') === 'courses';

export default function App() {
  const [input, setInput] = useState('');
  const { messages, status, tool, error, send, stop, retry } = useChat(
    isCoursePreview ? mockClient : chatClient,
    isCoursePreview ? coursePreviewMessages : undefined,
  );

  const turns = groupIntoTurns(messages);
  const activity = status === 'streaming' ? activityLabel(tool) : null;
  const hasStarted = messages.length > 0;
  const title = messages.find((message) => message.role === 'user')?.content ?? '';

  const handleSubmit = (text: string) => {
    send(text);
    setInput('');
  };

  const renderComposer = (variant: 'hero' | 'docked', suggestion?: string) => (
    <Composer
      value={input}
      isStreaming={status === 'streaming'}
      placeholder="Ask anything…"
      suggestion={suggestion}
      variant={variant}
      onChange={setInput}
      onSubmit={handleSubmit}
      onStop={stop}
    />
  );

  return (
    <div className="h-screen w-full overflow-hidden bg-white font-sans text-gburg-ink">
      <main className="relative h-full overflow-hidden bg-white">
        {isCoursePreview && (
          <div className="absolute inset-x-0 top-0 z-40 flex items-center justify-between px-6 py-5 text-[11px] text-gburg-gray md:px-12">
            <span>Course card preview</span>
            <a href="/" className="rounded-full text-gburg-blue underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gburg-blue">Back to chat</a>
          </div>
        )}
        <AnimatePresence initial={false} mode="popLayout">
          {hasStarted ? (
            <Conversation key="conversation" turns={turns} title={title} activity={activity} error={error} onRetry={retry} onAsk={handleSubmit} composer={renderComposer('docked')} />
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
  );
}
