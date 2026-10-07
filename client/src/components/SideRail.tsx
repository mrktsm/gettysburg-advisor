export type RailSession = {
  id: string;
  title: string;
  startedAt: number;
};

/** Today, Yesterday, or a short date such as Sep 28. */
export function sessionDateLabel(startedAt: number, now = new Date()): string {
  const start = new Date(startedAt);
  const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((today.getTime() - startDay.getTime()) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

type SideRailProps = {
  view: 'branding' | 'sessions';
  sessions: RailSession[];
  activeSessionId: string | null;
  onMenu: () => void;
  onNewSession: () => void;
  onSelectSession: (id: string) => void;
};

/**
 * Navy column at the mockup width (400px). The labeled toggle swaps
 * branding and sessions without changing that width.
 */
export function SideRail({
  view,
  sessions,
  activeSessionId,
  onMenu,
  onNewSession,
  onSelectSession,
}: SideRailProps) {
  const showingSessions = view === 'sessions';

  return (
    <aside className="flex h-full w-[400px] shrink-0 flex-col bg-navy px-10 py-7 text-white">
      <button
        type="button"
        aria-label={showingSessions ? 'Switch to welcome' : 'Switch to chat history'}
        onClick={onMenu}
        className="flex w-full shrink-0 items-center justify-end gap-3 text-sm font-semibold"
      >
        <span className="whitespace-nowrap">{showingSessions ? 'Chat history' : 'Welcome'}</span>
        <span
          aria-hidden
          className={`relative h-6 w-11 shrink-0 rounded-full ${showingSessions ? 'bg-orange' : 'bg-cornflower'}`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white ${
              showingSessions ? 'left-5' : 'left-0.5'
            }`}
          />
        </span>
      </button>

      {view === 'branding' ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center">
          <img src="/wordmark-white.png" alt="Gettysburg College" className="w-full" />
          <hr className="mt-5 h-1 w-16 border-0 bg-orange" />
          <p className="mt-5 text-lg font-semibold text-cornflower">Course Advisor</p>
          <h1 className="mt-3 font-serif text-2xl font-normal leading-snug">Plan your path forward.</h1>
        </div>
      ) : (
        <div className="mt-8 flex min-h-0 flex-1 flex-col">
          <h2 className="text-xl font-semibold">Sessions</h2>
          <button
            type="button"
            onClick={onNewSession}
            className="mt-4 rounded-xl bg-orange px-4 py-3 text-left text-sm font-semibold text-white"
          >
            + New session
          </button>
          <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
            {sessions.length === 0 ? (
              <p className="px-1 py-3 text-sm text-cornflower">No earlier sessions.</p>
            ) : (
              sessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onSelectSession(session.id)}
                  className={`mt-1 w-full rounded-xl px-3 py-3 text-left text-sm ${
                    session.id === activeSessionId ? 'bg-white/10' : 'hover:bg-white/5'
                  }`}
                >
                  <span className="block">{session.title}</span>
                  <span className="mt-0.5 block text-xs font-medium text-cornflower">
                    {sessionDateLabel(session.startedAt)}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
