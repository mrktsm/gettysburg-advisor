import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { UserRound } from 'lucide-react';
import type { Turn } from '../types';
import type { CourseRef } from '../types/course';
import type { Profile } from '../session/intake';
import { SKIP_INTAKE } from '../config';
import { cn } from '../lib/utils';
import { ConversationTurn } from './ConversationTurn';
import { CoursePanelProvider } from './CourseDetailsPanel';
import { PlanButton } from './PlanPanel';
import { ProfilePanel } from './ProfilePanel';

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
  /** Buttons for the plan panel's header (the summary). */
  actions?: ReactNode;
  /** True whenever this session has no saved profile yet. */
  profileIncomplete?: boolean;
  onCompleteProfile?: () => void;
  /** The "My Profile" panel (spec-1-4) — an independent overlay hosted here
   * alongside the course panel, not nested inside it. */
  profilePanelOpen: boolean;
  onOpenProfilePanel: () => void;
  onCloseProfilePanel: () => void;
  onProfileSaved: (profile: Profile) => void;
};

/** The chat view: title bar, scrolling turns, and the composer docked at the bottom. */
export function Conversation({
  turns,
  title,
  activity,
  error,
  onRetry,
  onAsk,
  onAttach,
  onFocusComposer,
  composer,
  actions,
  profileIncomplete,
  onCompleteProfile,
  profilePanelOpen,
  onOpenProfilePanel,
  onCloseProfilePanel,
  onProfileSaved,
}: ConversationProps) {
  const lastTurnRef = useRef<HTMLElement>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const turnCount = turns.length;

  // However the panel closes (Escape, scrim click, or its own X button —
  // all three route through `ProfilePanel`'s single `onClose` prop), focus
  // returns to the trigger that opened it rather than being dropped.
  const closeProfilePanel = () => {
    onCloseProfilePanel();
    profileTriggerRef.current?.focus({ preventScroll: true });
  };

  // Put each new question at the top of the view, with room below it for the reply. The view
  // then stays put while the reply streams in, so it reads from the top like a page; once it
  // runs past the composer, the student scrolls when they're ready rather than chasing the text.
  useLayoutEffect(() => {
    lastTurnRef.current?.scrollIntoView({ block: 'start' });
  }, [turnCount]);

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

      {/* Always visible whenever the conversation is on screen, regardless of
          whether a profile exists yet — the one persistent entry point into
          the profile panel. */}
      {/* Hidden along with intake while developing (VITE_SKIP_INTAKE). */}
      {!SKIP_INTAKE && <button
        ref={profileTriggerRef}
        type="button"
        onClick={onOpenProfilePanel}
        aria-expanded={profilePanelOpen}
        className="profile-trigger"
      >
        <UserRound aria-hidden="true" />
        My Profile
      </button>}

      <CoursePanelProvider onAttach={onAttach} onFocusComposer={onFocusComposer} closeKey={turnCount} planActions={actions}>
        {(panel, kind) => (
          // The course panel takes the right edge on wide screens; the chat recenters in what's left.
          // Its width changes in one step, so the text rewraps once rather than every frame, and then
          // it slides from where it was to its new place alongside the panel (see useSlideOnResize).
          <ChatColumn side={panel === 'side'} plan={kind === 'plan'}>
            <div className="chat-actions">
              <PlanButton />
            </div>
            {/* pt matches the turns' scroll-mt so the first message sits exactly where later ones
                anchor, and clear of the fade; pb leaves room for the composer floating over the bottom. */}
            <div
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
                    profileIncomplete={profileIncomplete}
                    onCompleteProfile={onCompleteProfile}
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

            {/* The composer floats over the bottom of the chat, which fades out behind it. */}
            <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-white via-white/95 to-transparent px-4 pb-5 pt-20', panel === 'side' ? 'md:px-6' : 'md:px-12')}>
              <div className="pointer-events-auto mx-auto flex w-full max-w-3xl justify-center">{composer}</div>
            </div>
          </ChatColumn>
        )}
      </CoursePanelProvider>

      {/* A second, independent overlay — never nested inside the course
          panel's provider, so the two coexist without either depending on
          the other's state. */}
      <ProfilePanel open={profilePanelOpen} onClose={closeProfilePanel} onProfileSaved={onProfileSaved} />
    </motion.section>
  );
}

/**
 * The chat's area, which gives up the right edge to the course panel. Its width changes in one
 * step; to move with the panel instead of jumping, it then slides from its old center to its new
 * one with the panel's timing. Only a transform animates, so nothing rewraps mid-slide.
 */
function ChatColumn({ side, plan, children }: { side: boolean; plan: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const widthRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const width = element.getBoundingClientRect().width;
    const previous = widthRef.current;
    widthRef.current = width;
    if (previous === null || previous === width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timing = { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
    // Centered content moves by half the change in width.
    element.animate([{ transform: `translateX(${(previous - width) / 2}px)` }, { transform: 'none' }], timing);
    // The top-right buttons hug the right edge, which moves by the whole change, so they get the
    // other half on top: they glide with the panel's edge instead of jumping under it.
    element.querySelector<HTMLElement>('.chat-actions')?.animate(
      [{ transform: `translateX(${(previous - width) / 2}px)` }, { transform: 'none' }],
      timing,
    );
    // While moving, the column is a layer of its own, so the buttons' z-index can't lift them over
    // the panel sliding in, and its edge would cover them for a frame. Opening, the column sits just
    // left of the panel, so it's raised for the slide; closing, it isn't, as its composer fade spans
    // the panel's way out.
    if (previous > width) {
      element.style.zIndex = '55';
      window.setTimeout(() => { element.style.zIndex = ''; }, timing.duration);
    }
  }, [side, plan]);

  return (
    // Beside the plan the chat narrows further, since the plan needs room for its courses and the week.
    <div ref={ref} className={cn('absolute inset-y-0 left-0', !side ? 'right-0' : plan ? 'right-[var(--plan-panel-width)]' : 'right-[var(--course-panel-width)]')}>
      {children}
    </div>
  );
}
