import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { chatClient } from './chat/client';
import { groupIntoTurns } from './chat/turns';
import { useChat } from './chat/useChat';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { SideRail, type RailSession } from './components/SideRail';
import { WelcomeScreen } from './components/WelcomeScreen';
import type { Message } from './types';

type SavedSession = RailSession & { messages: Message[] };

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

export default function App() {
  const [input, setInput] = useState('');
  const [railView, setRailView] = useState<'branding' | 'sessions'>('branding');
  const [savedSessions, setSavedSessions] = useState<SavedSession[]>([]);
  const [currentStartedAt, setCurrentStartedAt] = useState<number | null>(null);
  const { messages, status, error, send, stop, retry, clear, load } = useChat(chatClient);

  const turns = groupIntoTurns(messages);
  const hasStarted = messages.length > 0;
  const title = messages.find((message) => message.role === 'user')?.content ?? '';

  const currentTitle = messages.find((message) => message.role === 'user')?.content;
  const sessions: RailSession[] = [
    ...(currentTitle
      ? [{ id: 'current', title: currentTitle, startedAt: currentStartedAt ?? Date.now() }]
      : []),
    ...savedSessions,
  ].sort((a, b) => b.startedAt - a.startedAt);

  const archiveCurrent = (withoutId?: string) => {
    if (!currentTitle) return savedSessions.filter((session) => session.id !== withoutId);
    return [
      { id: newId(), title: currentTitle, messages, startedAt: currentStartedAt ?? Date.now() },
      ...savedSessions.filter((session) => session.id !== withoutId),
    ];
  };

  const handleSubmit = () => {
    if (!currentTitle) setCurrentStartedAt(Date.now());
    send(input);
    setInput('');
  };

  const handleNewSession = () => {
    if (currentTitle) setSavedSessions(archiveCurrent());
    clear();
    setInput('');
    setCurrentStartedAt(null);
    setRailView('branding');
  };

  const handleSelectSession = (id: string) => {
    if (id === 'current') return;
    const chosen = savedSessions.find((session) => session.id === id);
    if (!chosen) return;
    setSavedSessions(archiveCurrent(id));
    setCurrentStartedAt(chosen.startedAt);
    load(chosen.messages);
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
      <SideRail
        view={railView}
        sessions={sessions}
        activeSessionId={currentTitle ? 'current' : null}
        onMenu={() => setRailView((view) => (view === 'branding' ? 'sessions' : 'branding'))}
        onNewSession={handleNewSession}
        onSelectSession={handleSelectSession}
      />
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
