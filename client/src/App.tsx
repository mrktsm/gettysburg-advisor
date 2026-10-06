import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { chatClient } from './chat/client';
import { groupIntoTurns } from './chat/turns';
import { useChat } from './chat/useChat';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { SideRail } from './components/SideRail';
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

  const composer = (
    <Composer
      value={input}
      isStreaming={status === 'streaming'}
      onChange={setInput}
      onSubmit={handleSubmit}
      onStop={stop}
    />
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-white font-sans text-slate-900">
      <SideRail />
      <main className="relative h-full min-w-0 flex-1 overflow-hidden bg-white">
        <AnimatePresence initial={false} mode="popLayout">
          {hasStarted ? (
            <Conversation key="conversation" turns={turns} title={title} error={error} onRetry={retry} composer={composer} />
          ) : (
            <WelcomeScreen key="welcome" onSelectPrompt={setInput} composer={composer} />
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
