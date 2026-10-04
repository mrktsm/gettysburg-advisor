import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { chatClient } from './chat/client';
import { groupIntoTurns } from './chat/turns';
import { useChat } from './chat/useChat';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { WelcomeScreen } from './components/WelcomeScreen';

export default function App() {
  const [input, setInput] = useState('');
  const { messages, status, error, send, stop, retry } = useChat(chatClient);

  const turns = groupIntoTurns(messages);
  const hasStarted = messages.length > 0;
  const title = messages.find((message) => message.role === 'user')?.content ?? '';

  const handleSubmit = () => {
    send(input);
    setInput('');
  };

  const renderComposer = (placeholder: string, variant: 'hero' | 'docked') => (
    <Composer
      value={input}
      isStreaming={status === 'streaming'}
      placeholder={placeholder}
      variant={variant}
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
            <Conversation key="conversation" turns={turns} title={title} error={error} onRetry={retry} composer={renderComposer('Ask a follow-up…', 'docked')} />
          ) : (
            <WelcomeScreen
              key="welcome"
              input={input}
              renderComposer={(placeholder) => renderComposer(placeholder, 'hero')}
            />
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
