import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { activityLabel } from './chat/activity';
import { chatClient } from './chat/client';
import { groupIntoTurns } from './chat/turns';
import { useChat } from './chat/useChat';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { WelcomeScreen } from './components/WelcomeScreen';

export default function App() {
  const [input, setInput] = useState('');
  const { messages, status, tool, error, send, stop, retry } = useChat(chatClient);

  const turns = groupIntoTurns(messages);
  const activity = status === 'streaming' ? activityLabel(tool) : null;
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
    <div className="h-screen w-full overflow-hidden bg-white font-sans text-slate-900">
      <main className="relative h-full overflow-hidden bg-white">
        <AnimatePresence initial={false} mode="popLayout">
          {hasStarted ? (
            <Conversation key="conversation" turns={turns} title={title} activity={activity} error={error} onRetry={retry} onAsk={send} composer={composer} />
          ) : (
            <WelcomeScreen key="welcome" onSelectPrompt={setInput} composer={composer} />
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
