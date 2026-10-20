import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import type { Turn } from '../types';
import type { CourseRef } from '../types/course';
import { cn } from '../lib/utils';
import { ConversationTurn } from './ConversationTurn';
import { CoursePanelProvider } from './CourseDetailsPanel';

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
  /** Attaches a course to the composer's next message, or clears it. */
  onAttach: (course: CourseRef | null) => void;
  onFocusComposer: () => void;
  composer: ReactNode;
};

/** The chat view: title bar, scrolling turns, and the composer docked at the bottom. */
export function Conversation({ turns, title, activity, error, onRetry, onAsk, onAttach, onFocusComposer, composer }: ConversationProps) {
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
      {/* Named for screen readers only; a visible title read as too much. */}
      <h1 className="sr-only">{title}</h1>

      <CoursePanelProvider onAttach={onAttach} onFocusComposer={onFocusComposer} closeKey={turnCount}>
        {(panel) => (
          // The course panel takes the right edge on wide screens; the chat recenters in what's left.
          // Its width changes in one step, so the text rewraps once rather than every frame, and then
          // it slides from where it was to its new place alongside the panel (see useSlideOnResize).
          <ChatColumn side={panel === 'side'}>
            {/* pt matches the turns' scroll-mt so the first message sits exactly where later ones
                anchor, and clear of the fade; pb leaves room for the composer floating over the bottom. */}
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              // Beside the course panel the chat is already narrow, so its side margins shrink.
              className={cn('soft-scroll absolute inset-0 overflow-y-auto px-6 pb-44 pt-20', panel === 'side' ? 'md:px-6' : 'md:px-12')}
            >
              {/* Phones: messages sit 24px from the screen edge. Wider: 30px = the composer's 30px
                  left padding, so message text lines up with the input text. Beside the course panel
                  the inset goes, as on phones, so messages span the composer's width. */}
              <div className={cn('mx-auto flex w-full max-w-3xl flex-col', panel !== 'side' && 'md:px-[30px]')}>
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
                    className="-mt-4 mb-6 flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 font-ui text-[16px] text-red-800"
                  >
                    <span>{error}</span>
                    <button
                      type="button"
                      onClick={onRetry}
                      className="shrink-0 rounded-full border border-red-200 bg-white px-3 py-1 font-sans text-[13px] transition-colors hover:bg-red-100"
                    >
                      Try again
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Over an open details modal the composer rises above the dim, without its white fade. */}
            <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-5 pt-20', panel === 'side' ? 'md:px-6' : 'md:px-12', panel === 'modal' ? 'z-[60]' : 'z-30 bg-gradient-to-t from-white via-white/95 to-transparent')}>
              <div className="pointer-events-auto mx-auto flex w-full max-w-3xl justify-center">{composer}</div>
            </div>
          </ChatColumn>
        )}
      </CoursePanelProvider>
    </motion.section>
  );
}

/**
 * The chat's area, which gives up the right edge to the course panel. Its width changes in one
 * step; to move with the panel instead of jumping, it then slides from its old center to its new
 * one with the panel's timing. Only a transform animates, so nothing rewraps mid-slide.
 */
function ChatColumn({ side, children }: { side: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const widthRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const width = element.getBoundingClientRect().width;
    const previous = widthRef.current;
    widthRef.current = width;
    if (previous === null || previous === width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Centered content moves by half the change in width.
    element.animate(
      [{ transform: `translateX(${(previous - width) / 2}px)` }, { transform: 'none' }],
      { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [side]);

  return (
    <div ref={ref} className={cn('absolute inset-y-0 left-0', side ? 'right-[var(--course-panel-width)]' : 'right-0')}>
      {children}
    </div>
  );
}
