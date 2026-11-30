import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Award, BookMarked, GraduationCap, UserRound } from 'lucide-react';
import type { Turn } from '../types';
import type { PlannerController } from '../chat/usePlanner';
import type { CourseRef } from '../types/course';
import type { Profile } from '../session/intake';
import { SKIP_INTAKE } from '../config';
import { isPlannerDemo } from '../chat/preview';
import { cn } from '../lib/utils';
import { fetchDegreeProgress, fetchMajorProgress, fetchMinorProgress } from '../session/degreeProgress';
import { ConversationTurn } from './ConversationTurn';
import type { RetentionStatus } from '../session/tabState';
import { RetentionNotices } from './RetentionNotices';
import { CoursePanelProvider, type PlanRemovalRequest, type PlanRequest } from './CourseDetailsPanel';
import { PlanButton } from './PlanPanel';
import { ActionTooltip } from './ActionTooltip';
import { ProfileDisclosure } from './ProfileDisclosure';
import { ProfilePanel } from './ProfilePanel';
import { DegreeProgressPanel } from './DegreeProgressPanel';

/** Matches `ProfilePanel`/`DegreeProgressPanel`'s own breakpoint: only on a
 * wide-enough screen does a side panel sit beside the chat (and so need to
 * push it) rather than cover it as a bottom sheet. */
const WIDE_QUERY = '(min-width: 1024px)';

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

type ConversationProps = {
  persistSession?: boolean;
  retentionStatus?: RetentionStatus;
  onRetrySave?: () => void;
  planner?: PlannerController;
  showDropAreas?: boolean;
  turns: Turn[];
  title: string;
  /** What the assistant is doing, while the newest reply has no words yet. */
  activity?: string | null;
  error: string | null;
  onRetry: () => void;
  /** Sends a follow-up question on the student's behalf, e.g. from a course row. */
  onAsk: (text: string, options?: { silent?: boolean }) => void;
  onEdit: (id: string, text: string) => void;
  isStreaming: boolean;
  /** Attaches a course to the composer's next message, or clears it. */
  onAttach: (course: CourseRef | null) => void;
  onFocusComposer: () => void;
  composer: ReactNode;
  /** Buttons for the plan panel's header (the PDF download). */
  actions?: ReactNode;
  /** True whenever this session has no saved profile yet. */
  profileIncomplete?: boolean;
  onCompleteProfile?: () => void;
  /** The student's optional, intake-only name (`Profile.name`) — when set,
   * customizes the "My Profile" button to "{name}'s Profile" instead
   * of the generic default. */
  profileName?: string | null;
  /** The "My Profile" panel (spec-1-4) — an independent overlay hosted here
   * alongside the course panel, not nested inside it. */
  profilePanelOpen: boolean;
  onOpenProfilePanel: () => void;
  onCloseProfilePanel: () => void;
  /** True only when this open was triggered by "Complete your profile"
   * (`onCompleteProfile`), never by the plain "My Profile" button —
   * forwarded to `ProfilePanel` so it shows the same "needs a major/course"
   * validation `IntakeBoard` shows, but only for that nudged visit. */
  profileCompletionPrompted?: boolean;
  onProfileSaved: (profile: Profile) => void;
  /** The session's current saved profile, as `App.tsx` sees it — including
   * a change the chat's own `update_profile` tool just made. Forwarded to
   * `ProfilePanel` and each `DegreeProgressPanel` instance so a panel
   * that's already open picks up that change live, instead of showing
   * stale data until the student closes and reopens it. */
  profile: Profile | null;
  /** The "Gettysburg Curriculum" panel (spec-3-2) — the first instantiation
   * of the shared `DegreeProgressPanel` shell (Epic 4's Major Requirement
   * panel reuses it with a different `programId`/`title`). Mutually
   * exclusive with `profilePanelOpen` by construction upstream in
   * `App.tsx`'s single `activeRightPanel` state — never both `true`. */
  curriculumPanelOpen: boolean;
  onOpenCurriculumPanel: () => void;
  onCloseCurriculumPanel: () => void;
  /** Forwarded straight to `DegreeProgressPanel`'s `onFirstLoadResolved` —
   * `App.tsx` owns the once-per-session auto-open bookkeeping. */
  onCurriculumFirstLoadResolved: (success: boolean) => void;
  /** The "Major Progress" panel (spec-4-4) — the second instantiation of
   * the shared `DegreeProgressPanel` shell, mirroring the curriculum
   * panel's props exactly. Mutually exclusive with every other right-edge
   * panel via `App.tsx`'s single `activeRightPanel` state. */
  majorPanelOpen: boolean;
  onOpenMajorPanel: () => void;
  onCloseMajorPanel: () => void;
  onMajorFirstLoadResolved: (success: boolean) => void;
  /** The "Minor Progress" panel (spec-4-5) — the third instantiation of the
   * shared `DegreeProgressPanel` shell, mirroring the major panel's props
   * exactly ("same mechanism, mirrored, not a second implementation" --
   * epics.md Story 4.5). Mutually exclusive with every other right-edge
   * panel via `App.tsx`'s single `activeRightPanel` state. */
  minorPanelOpen: boolean;
  onOpenMinorPanel: () => void;
  onCloseMinorPanel: () => void;
  onMinorFirstLoadResolved: (success: boolean) => void;
  /** Closes whichever right-edge panel is open — called when course details
   * or the plan opens, so only one panel is ever open at a time. */
  onCloseAnyRightPanel: () => void;
};

/** The chat view: title bar, scrolling turns, and the composer docked at the bottom. */
export function Conversation({
  persistSession = false,
  retentionStatus = 'saved',
  onRetrySave,
  planner,
  showDropAreas,
  turns,
  title,
  activity,
  error,
  onRetry,
  onAsk,
  onEdit,
  isStreaming,
  onAttach,
  onFocusComposer,
  composer,
  actions,
  profileIncomplete,
  onCompleteProfile,
  profileName,
  profilePanelOpen,
  onOpenProfilePanel,
  onCloseProfilePanel,
  profileCompletionPrompted = false,
  onProfileSaved,
  profile,
  curriculumPanelOpen,
  onOpenCurriculumPanel,
  onCloseCurriculumPanel,
  onCurriculumFirstLoadResolved,
  majorPanelOpen,
  onOpenMajorPanel,
  onCloseMajorPanel,
  onMajorFirstLoadResolved,
  minorPanelOpen,
  onOpenMinorPanel,
  onCloseMinorPanel,
  onMinorFirstLoadResolved,
  onCloseAnyRightPanel,
}: ConversationProps) {
  const lastTurnRef = useRef<HTMLElement>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const curriculumTriggerRef = useRef<HTMLButtonElement>(null);
  const majorTriggerRef = useRef<HTMLButtonElement>(null);
  const minorTriggerRef = useRef<HTMLButtonElement>(null);
  const turnCount = turns.length;
  // Bumps on every save (a fresh `intake_profiles` row, server-side) —
  // `DegreeProgressPanel`'s live-refresh effect keys on this, not on
  // `profile` itself, so an unrelated re-render of `App` doesn't trigger a
  // refetch via a merely-new-but-unchanged profile object reference.
  const profileVersion = profile?.captured_at ?? null;
  // Courses the advisor put in the plan because the student asked, each named by its reply and place in it.
  const planRequests: PlanRequest[] = turns.flatMap(({ assistant }) =>
    (assistant?.parts ?? []).flatMap((part, index) => (part.type === 'plan' ? [{ key: `${assistant!.id}:${index}`, courses: part.courses }] : [])));
  // Courses the advisor took back out of the plan because the student asked (FR-49), the same shape as above.
  const planRemovalRequests: PlanRemovalRequest[] = turns.flatMap(({ assistant }) =>
    (assistant?.parts ?? []).flatMap((part, index) => (part.type === 'plan_removed' ? [{ key: `${assistant!.id}:${index}`, courses: part.courses }] : [])));
  // Every recommendation card fetched so far, across every "Suggest more courses" batch, in one
  // running list (FR-45) — a 'courses' part only ever renders this full aggregate at its OWN
  // position when it is the latest one; an earlier 'courses' part renders nothing, since its own
  // cards are already included in the latest render. This is what makes "Suggest more courses"
  // look like it appends to the existing list rather than opening a new block below it, without
  // literally moving a list across turns that are otherwise immutable once rendered.
  const courseCardKeys = turns.flatMap(({ assistant }) =>
    (assistant?.parts ?? []).flatMap((part, index) => (part.type === 'courses' ? [`${assistant!.id}:${index}`] : [])));
  const latestCourseCardKey = courseCardKeys[courseCardKeys.length - 1] ?? null;
  const allRecommendedCourses = turns.flatMap(({ assistant }) =>
    (assistant?.parts ?? []).flatMap((part) => (part.type === 'courses' ? part.courses : [])));
  const isWideLayout = useMediaQuery(WIDE_QUERY);
  const showAdvisingTools = !SKIP_INTAKE && !isPlannerDemo;
  const toolsInColumn = useMediaQuery('(min-width: 768px)');
  const tooltipSide = toolsInColumn ? 'right' : undefined;
  const advisingTools = [
    {
      icon: UserRound,
      id: 'profile',
      label: profileName ? `${profileName}'s Profile` : 'My Profile',
      ref: profileTriggerRef,
      expanded: profilePanelOpen,
      toggle: onOpenProfilePanel,
    },
    {
      icon: GraduationCap,
      id: 'curriculum',
      label: 'Gettysburg Curriculum',
      ref: curriculumTriggerRef,
      expanded: curriculumPanelOpen,
      toggle: onOpenCurriculumPanel,
    },
    {
      icon: Award,
      id: 'major',
      label: 'Major Progress',
      ref: majorTriggerRef,
      expanded: majorPanelOpen,
      toggle: onOpenMajorPanel,
    },
    {
      icon: BookMarked,
      id: 'minor',
      label: 'Minor Progress',
      ref: minorTriggerRef,
      expanded: minorPanelOpen,
      toggle: onOpenMinorPanel,
    },
  ];
  // Any right-edge panel being open narrows the conversation column on a
  // wide layout (spec-3-2 amendment) — mutually exclusive upstream, so only
  // one of these is ever true at once.
  const rightPanelOpen = profilePanelOpen || curriculumPanelOpen || majorPanelOpen || minorPanelOpen;

  // However the panel closes (Escape, scrim click, or its own X button —
  // all three route through `ProfilePanel`'s single `onClose` prop), focus
  // returns to the trigger that opened it rather than being dropped.
  const closeProfilePanel = () => {
    onCloseProfilePanel();
    profileTriggerRef.current?.focus({ preventScroll: true });
  };

  const closeCurriculumPanel = () => {
    onCloseCurriculumPanel();
    curriculumTriggerRef.current?.focus({ preventScroll: true });
  };

  const closeMajorPanel = () => {
    onCloseMajorPanel();
    majorTriggerRef.current?.focus({ preventScroll: true });
  };

  const closeMinorPanel = () => {
    onCloseMinorPanel();
    minorTriggerRef.current?.focus({ preventScroll: true });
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
      {/* Named for screen readers only; a visible title read as too much. */}
      <h1 className="sr-only">{title}</h1>

      <CoursePanelProvider
        planner={planner}
        showDropAreas={showDropAreas}
        persistSession={persistSession}
        onAttach={onAttach}
        onFocusComposer={onFocusComposer}
        closeKey={turnCount}
        planActions={actions}
        planRequests={planRequests}
        planRemovalRequests={planRemovalRequests}
        rightPanelOpen={rightPanelOpen}
        onPanelOpen={onCloseAnyRightPanel}
      >
        {(panel, kind) => {
          const narrowed = panel === 'side' || (rightPanelOpen && isWideLayout);
          const chatPadding = narrowed ? 'md:px-6' : 'md:px-12';
          const widthVar = panel === 'side'
            ? (kind === 'plan' ? '--plan-panel-width' : '--course-panel-width')
            : '--profile-panel-width';
          return (
            <div className={cn('conversation-workspace', !showAdvisingTools && 'conversation-workspace-plan-only')}>
              {showAdvisingTools && (
                <nav className="conversation-tools" aria-label="Advising tools">
                  {advisingTools.map(({ id, icon: Icon, label, ref, expanded, toggle }) => (
                    <ActionTooltip
                      key={id}
                      ref={ref}
                      label={label}
                      side={tooltipSide}
                      aria-label={label}
                      aria-expanded={expanded}
                      aria-haspopup="dialog"
                      onClick={toggle}
                      className="conversation-tool"
                    >
                      <Icon aria-hidden="true" />
                    </ActionTooltip>
                  ))}
                </nav>
              )}
              <div
                className="conversation-plan-action"
                style={narrowed ? { right: `calc(var(${widthVar}) + 16px)` } : undefined}
              >
                <PlanButton />
              </div>
              <div className="relative min-h-0 min-w-0">
                <ChatColumn side={narrowed} widthVar={widthVar}>
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-30 h-16 bg-gradient-to-b from-white from-[40%] to-transparent" />
                  <div className={cn('soft-scroll absolute inset-0 overflow-y-auto px-6 pb-44 pt-16', chatPadding)}>
                    {/* Phones: messages sit 24px from the screen edge. Wider: 30px = the composer's 30px
                        left padding, so message text lines up with the input text. Beside the course panel
                        the inset goes, as on phones, so messages span the composer's width. */}
                    <div className={cn('mx-auto flex w-full max-w-3xl flex-col', panel !== 'side' && 'md:px-[30px]')}>
                      {/* Reached only right after the intake board saves (or a resumed upload) — every
                          other way into this screen already has at least one turn by the time it mounts
                          (the Welcome screen sends the student's own first message before switching here).
                          Without this, that transition landed on a silently empty chat with no cue to type
                          anything. Never shown once there's a real turn. Branches on `profileIncomplete`
                          (a saved-but-not-meaningfully-complete profile counts as incomplete too, e.g. one
                          with no major and not an Incoming Student, see App.tsx) rather than reusing the
                          generic "answer with no profile" disclosure — there's no answer yet to attach it to. */}
                      {turnCount === 0 && (
                        profileIncomplete ? (
                          onCompleteProfile && (
                            <ProfileDisclosure
                              onComplete={onCompleteProfile}
                              onProfileSaved={onProfileSaved}
                              message="How can I help you with planning your courses? Ask me anything, or complete your profile for recommendations tailored to you."
                            />
                          )
                        ) : (
                          <div className="rounded-2xl border border-black/[0.06] bg-gburg-sand/50 px-4 py-3 font-ui text-[15px] leading-snug text-gburg-gray">
                            Your profile is all set. Ask me anything — course recommendations, requirement checks, or building your schedule — to get started.
                          </div>
                        )
                      )}
                      {turns.map((turn, index) => (
                        <ConversationTurn
                          key={turn.user.id}
                          ref={index === turnCount - 1 ? lastTurnRef : undefined}
                          turn={turn}
                          activity={index === turnCount - 1 ? activity : null}
                          isLast={index === turnCount - 1}
                          onAsk={onAsk}
                          onEdit={onEdit}
                          isStreaming={isStreaming}
                          latestCourseCardKey={latestCourseCardKey}
                          allRecommendedCourses={allRecommendedCourses}
                          profileIncomplete={profileIncomplete}
                          onCompleteProfile={onCompleteProfile}
                          onProfileSaved={onProfileSaved}
                        />
                      ))}

                      {!isStreaming && !error && turns.at(-1)?.user.cancelled && (
                        <div role="status" className="flex items-center justify-between gap-3 rounded-2xl bg-stone-50 px-4 py-3 text-sm text-gburg-gray">
                          <span>This reply was interrupted. You can retry or send a new question.</span>
                          <button type="button" onClick={onRetry} className="shrink-0 rounded-full border bg-white px-3 py-1">Try again</button>
                        </div>
                      )}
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

                  <div
                    className={cn(
                      'pointer-events-none absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-white via-white/95 to-transparent px-4 pb-5 pt-20',
                      chatPadding,
                    )}
                  >
                    <div className="pointer-events-auto mx-auto flex w-full max-w-3xl flex-col gap-2">
                      <RetentionNotices chatStatus={retentionStatus} onRetryChat={onRetrySave} />
                      {composer}
                    </div>
                  </div>
                </ChatColumn>
              </div>
            </div>
          );
        }}
      </CoursePanelProvider>

      {/* Never nested inside the course panel's provider, so neither depends
          on its state. Mutually exclusive with `DegreeProgressPanel` below
          via `App.tsx`'s single `activeRightPanel` state (spec-3-2
          amendment) — opening one closes the other, so these are never both
          open at once. */}
      <ProfilePanel
        open={profilePanelOpen}
        onClose={closeProfilePanel}
        onProfileSaved={onProfileSaved}
        profile={profile}
        onAsk={onAsk}
        hasConversation={turnCount > 0}
        requireCompletion={profileCompletionPrompted}
      />

      {/* The first instantiation of the shared `DegreeProgressPanel` shell
          (spec-3-2). Always enabled, unlike the major/minor instances below —
          the Gettysburg Curriculum applies to every student regardless of
          profile completeness (or even whether one exists at all), and the
          server now evaluates it against zero completed courses rather than
          returning a no-profile special case. */}
      <DegreeProgressPanel
        programId="curriculum"
        title="Gettysburg Curriculum"
        enabled={true}
        open={curriculumPanelOpen}
        onClose={closeCurriculumPanel}
        fetchProgress={() => fetchDegreeProgress('curriculum')}
        onFirstLoadResolved={onCurriculumFirstLoadResolved}
        profileVersion={profileVersion}
      />

      {/* The second instantiation of the shared `DegreeProgressPanel` shell
          (spec-4-4) — the "Major Progress" panel, resolving its own
          program_id server-side rather than being handed one. */}
      <DegreeProgressPanel
        programId="major"
        title="Major Progress"
        enabled={!profileIncomplete}
        open={majorPanelOpen}
        onClose={closeMajorPanel}
        fetchProgress={fetchMajorProgress}
        emptyMessage="You haven't declared or indicated an intended major yet."
        onFirstLoadResolved={onMajorFirstLoadResolved}
        profileVersion={profileVersion}
      />

      {/* The third instantiation of the shared `DegreeProgressPanel` shell
          (spec-4-5) — the "Minor Progress" panel, same mechanism as the
          major panel above, mirrored. */}
      <DegreeProgressPanel
        programId="minor"
        title="Minor Progress"
        enabled={!profileIncomplete}
        open={minorPanelOpen}
        onClose={closeMinorPanel}
        fetchProgress={fetchMinorProgress}
        emptyMessage="You haven't declared or indicated an intended minor yet."
        onFirstLoadResolved={onMinorFirstLoadResolved}
        profileVersion={profileVersion}
      />
    </motion.section>
  );
}

/**
 * The chat's area, which gives up the right edge to whichever panel is open. Its width changes in
 * one step; to move with the panel instead of jumping, it then slides from its old center to its
 * new one with the panel's timing. Only a transform animates, so nothing rewraps mid-slide.
 */
function ChatColumn({
  side,
  widthVar = '--course-panel-width',
  children,
}: {
  side: boolean;
  /** Which CSS width variable to narrow by — the course panel (400–800px), the plan (wider, for
   * its week), and the profile/curriculum panel (380–480px) are different widths, so the caller
   * must say which one is actually open. */
  widthVar?: '--course-panel-width' | '--plan-panel-width' | '--profile-panel-width';
  children: ReactNode;
}) {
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
  }, [side, widthVar]);

  return (
    <div
      ref={ref}
      className="absolute inset-y-0 left-0"
      style={{ right: side ? `var(${widthVar})` : 0 }}
    >
      {children}
    </div>
  );
}
