import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import type { Turn } from '../types';
import { ConversationTurn } from './ConversationTurn';

/** How close to the bottom still counts as "following along". */
const AT_BOTTOM_SLACK_PX = 40;

type ConversationProps = {
  turns: Turn[];
  title: string;
  /** What the assistant is doing, while the newest reply has no words yet. */
  activity?: string | null;
  error: string | null;
  onRetry: () => void;
  /** Sends a follow-up question on the student's behalf, e.g. from a course row. */
  onAsk: (text: string) => void;
  composer: ReactNode;
};

/** The chat view: title bar, scrolling turns, and the composer docked at the bottom. */
export function Conversation({ turns, title, activity, error, onRetry, onAsk, composer }: ConversationProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastTurnRef = useRef<HTMLElement>(null);
  const followRef = useRef(false);
  const turnCount = turns.length;

  // Put each new question at the top of the view, with room below it for the reply.
  // Scrolling up to older turns still works; it just stops the auto-follow below.
  useLayoutEffect(() => {
    followRef.current = false;
    lastTurnRef.current?.scrollIntoView({ block: 'start' });
  }, [turnCount]);

  // Once a reply grows past the bottom of the view, keep following it.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller && followRef.current) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  });

  const handleScroll = () => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    followRef.current = distanceFromBottom < AT_BOTTOM_SLACK_PX;
  };

  return (
    <motion.section
      key="conversation"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.48, delay: 0.18 }}
      className="absolute inset-0 flex min-h-0 flex-col bg-white"
    >
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4, delay: 0.3 }}
        className="pointer-events-none absolute inset-x-0 top-0 z-30 h-20 bg-gradient-to-b from-white from-[60%] via-white/60 via-[80%] to-transparent"
      />
      <motion.header
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-none absolute inset-x-0 top-0 z-40 flex h-12 items-center justify-center px-16"
      >
        <p className="max-w-xl truncate text-center text-[13px] font-medium text-slate-600">{title}</p>
      </motion.header>

      {/* pt matches the turns' scroll-mt so the first message sits exactly where later ones
          anchor, and clear of the fade; pb leaves room for the composer floating over the bottom. */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="absolute inset-0 overflow-y-auto px-4 pb-44 pt-20 md:px-12"
      >
        {/* 21px = the composer's px-5 plus its 1px border, so message text lines up with the input text. */}
        <div className="mx-auto flex w-full max-w-3xl flex-col px-[21px]">
          {turns.map((turn, index) => (
            <ConversationTurn
              key={turn.user.id}
              ref={index === turnCount - 1 ? lastTurnRef : undefined}
              turn={turn}
              activity={index === turnCount - 1 ? activity : null}
              isLast={index === turnCount - 1}
              onAsk={onAsk}
            />
          ))}

          {error && (
            <div
              role="alert"
              className="-mt-4 mb-6 flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={onRetry}
                className="shrink-0 rounded-lg border border-red-200 bg-white px-2.5 py-1 font-medium transition-colors hover:bg-red-100"
              >
                Try again
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-white via-white/95 to-transparent px-4 pb-5 pt-20 md:px-12">
        <div className="pointer-events-auto mx-auto flex w-full max-w-3xl justify-center">{composer}</div>
      </div>
    </motion.section>
  );
}
