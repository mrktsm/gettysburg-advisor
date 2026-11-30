import { useEffect, useRef, useState } from 'react';
import type { CourseRef } from './types/course';
import { AnimatePresence } from 'framer-motion';
import { activityLabel } from './chat/activity';
import { chatClient } from './chat/client';
import { groupIntoTurns } from './chat/turns';
import { useChat } from './chat/useChat';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { IntakeBoard } from './components/IntakeBoard';
import { WelcomeScreen } from './components/WelcomeScreen';
import { PrivacyGate } from './components/PrivacyNotice';
import { mockClient } from './chat/mockClient';
import { coursePreviewMessages, previewPlan } from './chat/coursePreview';
import { isCoursePreview, isPlanPreview, isPlannerDemo, isDropAreaPreview, isPlannerActivityTree, usePreviewMock } from './chat/preview';
import { createPlannerDemo } from './chat/plannerDemo';
import { usePlanner } from './chat/usePlanner';
import { SKIP_INTAKE, USING_MOCK_BACKEND } from './config';
import { ensureSession } from './session/session';
import { onSessionExpired } from './session/sessionEvents';
import { fetchProfile } from './session/intake';
import type { Profile, ProfileSeed } from './session/intake';
import { canSummarize, fetchSummary, TOO_LITTLE_MESSAGE } from './chat/summary';
import { SummaryButton } from './components/SummaryButton';
import { SummaryPanel } from './components/SummaryPanel';
import { TooltipPreview } from './components/TooltipPreview';
import type { Summary } from './types/summary';

// Neither a real backend to open a session against, so the privacy-notice gate is skipped.
const privacyGateEnabled = !USING_MOCK_BACKEND && !isCoursePreview;

/** Welcome → Intake → Conversation, replacing the old two-state toggle. */
type Screen = 'welcome' | 'intake' | 'conversation';

/** A real question typed before intake was known to be needed, held onto
 * while the student completes it so it can be sent once they're done. */
type PendingSubmission = { text: string; attachment?: CourseRef };

/** Which of the right-edge panels is open, if any — mutually exclusive by
 * construction (spec-3-2 amendment): opening one sets this to that value,
 * which by itself closes whichever the other was. `'major'` (spec-4-4) and
 * `'minor'` (spec-4-5) are further values in this same union, not
 * standalone booleans. */
type RightPanel = 'profile' | 'curriculum' | 'major' | 'minor' | null;

export default function App() {
  return new URLSearchParams(window.location.search).get('preview') === 'tooltips' ? <TooltipPreview /> : <CourseAdvisorApp />;
}

function CourseAdvisorApp() {
  const [demoSeed] = useState(() => isPlannerDemo ? createPlannerDemo() : null);
  const [input, setInput] = useState('');
  // A course from the list attached to the next message (the chip in the composer).
  const [attachment, setAttachment] = useState<CourseRef | null>(null);
  const [composerFocus, setComposerFocus] = useState(0);
  // A preview opens on its canned conversation, past the welcome screen.
  const [screen, setScreen] = useState<Screen>(isCoursePreview ? 'conversation' : 'welcome');
  const [profile, setProfile] = useState<Profile | null>(null);
  // A client-side-parsed emailed-export file (spec-1-7), picked on the
  // Welcome screen — takes precedence over `profile` when `IntakeBoard`
  // opens, since choosing a file is a deliberate "resume from this instead"
  // action. Not persisted anywhere beyond that one open (no localStorage,
  // no draft).
  const [uploadSeed, setUploadSeed] = useState<ProfileSeed | null>(null);
  // Which right-edge panel ("My Profile" or "Gettysburg Curriculum") is
  // open, if any — mutually exclusive by construction (spec-3-2 amendment,
  // reversing the original "both can be open at once"). Lives here, not
  // inside `Conversation`/the panels themselves — `Conversation` only
  // renders while `screen === 'conversation'` (unmounting/remounting on
  // every trip through the intake board), while `App` itself persists for
  // the whole session; state living lower down would reset on every
  // remount and could re-auto-open a panel the student deliberately closed.
  const [activeRightPanel, setActiveRightPanel] = useState<RightPanel>(null);
  // Derived, not stored separately — `activeRightPanel` is the single
  // source of truth for which (if either) panel is open.
  const profilePanelOpen = activeRightPanel === 'profile';
  const curriculumPanelOpen = activeRightPanel === 'curriculum';
  const majorPanelOpen = activeRightPanel === 'major';
  const minorPanelOpen = activeRightPanel === 'minor';
  // True once the mount-time profile fetch has settled (success or failure) —
  // handleSubmit's intake-skip check must not run before this, or a
  // submission landing mid-fetch could be misrouted.
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [pendingSubmission, setPendingSubmission] = useState<PendingSubmission | null>(null);
  const planner = usePlanner(demoSeed?.entries ?? (isPlanPreview ? previewPlan : []), isPlanPreview, demoSeed?.term ?? (isPlanPreview ? 'Fall 2026' : null));
  const resetPlanner = planner.reset;
  const { messages, status, tool, error, send, stop, retry } = useChat(
    usePreviewMock ? mockClient : chatClient,
    demoSeed?.messages ?? (isCoursePreview ? coursePreviewMessages : undefined),
    { getPlanner: planner.getSnapshot, onPlanner: planner.apply },
    isPlannerActivityTree,
  );

  const [summary, setSummary] = useState<Summary | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const summaryAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => summaryAbortRef.current?.abort(), []);

  const summarize = async () => {
    const controller = new AbortController();
    summaryAbortRef.current = controller;
    setSummarizing(true);
    setSummaryError(null);
    try {
      setSummary(await fetchSummary(messages, controller.signal));
    } catch (caught) {
      if (!controller.signal.aborted) {
        setSummaryError(caught instanceof Error ? caught.message : 'Unable to generate a summary.');
      }
    } finally {
      setSummarizing(false);
    }
  };

  const turns = groupIntoTurns(messages);
  // Shown before the reply starts, and again whenever the assistant pauses mid-reply for a tool.
  const reply = messages[messages.length - 1];
  const replying = reply?.role === 'assistant' && Boolean(reply.parts?.length);
  const activity = status === 'streaming' && (tool || !replying) ? activityLabel(tool) : null;
  const hasConversation = messages.length > 0;
  const title = messages.find((message) => message.role === 'user')?.content ?? '';

  // `App.tsx`'s own profile-fetch: awaits the same `ensureSession()`
  // `PrivacyGate` already calls (deduped there — see session.ts) before
  // reading the profile, so it never races the privacy-notice bootstrap.
  useEffect(() => {
    if (!privacyGateEnabled) {
      // No real backend/session to read a profile from (mock replies, the
      // course-list preview).
      setProfileLoaded(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await ensureSession();
        const loaded = await fetchProfile();
        if (!cancelled) setProfile(loaded);
      } catch {
        if (!cancelled) setProfile(null);
      } finally {
        if (!cancelled) setProfileLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // A session restart (a 410 mid-conversation) means a fresh, profile-less
  // session — never silently inherit the old one's profile.
  useEffect(() => {
    if (!privacyGateEnabled) return;
    return onSessionExpired(() => {
      resetPlanner();
      setProfile(null);
      setProfileLoaded(true);
      setScreen('welcome');
      setPendingSubmission(null);
      // Otherwise either panel can silently reappear next time the
      // conversation screen remounts, without the student having clicked
      // its trigger.
      setActiveRightPanel(null);
      setUploadSeed(null);
    });
  }, [resetPlanner]);

  // Resolves a submission that arrived before the profile fetch settled, or
  // one made while still on the welcome screen generally: once the fetch is
  // in, either send straight into conversation (profile already exists) or
  // detour through intake first.
  useEffect(() => {
    if (!profileLoaded || !pendingSubmission || screen !== 'welcome') return;
    if (profile) {
      const { text, attachment: pendingAttachment } = pendingSubmission;
      setPendingSubmission(null);
      setScreen('conversation');
      send(text, pendingAttachment);
    } else {
      setScreen('intake');
    }
  }, [profileLoaded, pendingSubmission, screen, profile, send]);

  const handleSubmit = (text: string) => {
    const isPreprompt = !input.trim();
    const courseContext = attachment ?? undefined;
    setInput('');
    setAttachment(null);

    if (screen === 'conversation') {
      send(text, courseContext);
      return;
    }

    if (isPreprompt || SKIP_INTAKE) {
      // Skips intake: the composer's submit-while-empty-sends-suggestion
      // mechanism, or VITE_SKIP_INTAKE while developing.
      setScreen('conversation');
      send(text, courseContext);
      return;
    }

    // A real typed question with no profile decision made yet. Routing
    // happens in the effect above, once the mount-time fetch has settled.
    // Don't clobber one already queued — a second submission landing before
    // the first has routed is ignored rather than silently losing the first.
    setPendingSubmission((current) => current ?? { text, attachment: courseContext });
  };

  // Picking a valid emailed-export file on the Welcome screen opens the
  // intake board pre-filled from it, same as resuming a saved profile would
  // (spec-1-7) — the email field is never part of the export, so the
  // student still types it fresh.
  const handleResumeFromFile = (seed: ProfileSeed) => {
    setUploadSeed(seed);
    setScreen('intake');
  };

  // "Complete your profile" on the Welcome screen — opens the intake board
  // directly, without needing a typed question to trigger it first.
  const handleStartIntake = () => {
    setScreen('intake');
  };

  const handleProfileSaved = (saved: Profile) => {
    setProfile(saved);
    setUploadSeed(null);
    setScreen('conversation');
    if (pendingSubmission) {
      const { text, attachment: pendingAttachment } = pendingSubmission;
      setPendingSubmission(null);
      send(text, pendingAttachment);
    }
    // Else: reached via the mid-conversation "Complete your profile" action —
    // returns to the same conversation thread, not a new one.
  };

  // `DegreeProgressPanel`'s fetch-on-mount settling, forwarded up from
  // `Conversation`/`DegreeProgressPanel`. No longer auto-opens the panel —
  // the student opens it themselves via its trigger; this is kept as a
  // no-op hook rather than removed, so a future feature (e.g. a badge on
  // the trigger once progress is ready) has somewhere to plug in without
  // re-threading the prop chain.
  const handleCurriculumFirstLoadResolved = () => {};

  // Same no-op-hook rationale as `handleCurriculumFirstLoadResolved` above,
  // mirrored for the "Major Progress" panel (spec-4-4).
  const handleMajorFirstLoadResolved = () => {};

  // Same no-op-hook rationale, mirrored for the "Minor Progress" panel
  // (spec-4-5).
  const handleMinorFirstLoadResolved = () => {};

  const renderComposer = (variant: 'hero' | 'docked', suggestion?: string) => (
    <Composer
      value={input}
      isStreaming={status === 'streaming'}
      placeholder="Ask anything…"
      suggestion={suggestion}
      variant={variant}
      attachment={variant === 'docked' ? attachment : null}
      onRemoveAttachment={() => setAttachment(null)}
      focusKey={composerFocus}
      // A real question is queued, waiting on the mount-time profile fetch
      // to settle before it can be routed — keep the composer visibly busy
      // rather than silently accepting more input meanwhile.
      busy={screen === 'welcome' && pendingSubmission !== null}
      onChange={setInput}
      onSubmit={handleSubmit}
      onStop={stop}
    />
  );

  return (
    <PrivacyGate enabled={privacyGateEnabled && !SKIP_INTAKE}>
      <div className="h-screen w-full overflow-hidden bg-white font-sans text-gburg-ink">
        <main className="relative h-full overflow-hidden bg-white">
          <AnimatePresence initial={false} mode="popLayout">
            {screen === 'conversation' ? (
              <Conversation
                planner={planner}
                showDropAreas={isDropAreaPreview}
                key="conversation"
                turns={turns}
                title={title}
                activity={activity}
                isStreaming={status === 'streaming'}
                error={error}
                onRetry={retry}
                onAsk={send}
                onAttach={setAttachment}
                onFocusComposer={() => setComposerFocus((n) => n + 1)}
                composer={renderComposer('docked')}
                actions={
                  <SummaryButton
                    enabled={status === 'idle' && canSummarize(messages)}
                    loading={summarizing}
                    hint={status === 'streaming' ? 'Wait for the reply to finish.' : TOO_LITTLE_MESSAGE}
                    error={summaryError}
                    onClick={summarize}
                  />
                }
                profileIncomplete={!isPlannerDemo && !SKIP_INTAKE && profileLoaded && profile === null}
                onCompleteProfile={() => setActiveRightPanel('profile')}
                profileName={profile?.name ?? null}
                profilePanelOpen={profilePanelOpen}
                // Toggles: clicking the trigger while its own panel is already
                // open closes it, same as the close button would — clicking
                // it while the *other* panel is open switches to this one
                // (closing that one by construction, same as before).
                onOpenProfilePanel={() => setActiveRightPanel((current) => (current === 'profile' ? null : 'profile'))}
                onCloseProfilePanel={() => setActiveRightPanel((current) => (current === 'profile' ? null : current))}
                onProfileSaved={setProfile}
                curriculumPanelOpen={curriculumPanelOpen}
                onOpenCurriculumPanel={() => setActiveRightPanel((current) => (current === 'curriculum' ? null : 'curriculum'))}
                onCloseCurriculumPanel={() => setActiveRightPanel((current) => (current === 'curriculum' ? null : current))}
                onCurriculumFirstLoadResolved={handleCurriculumFirstLoadResolved}
                majorPanelOpen={majorPanelOpen}
                onOpenMajorPanel={() => setActiveRightPanel((current) => (current === 'major' ? null : 'major'))}
                onCloseMajorPanel={() => setActiveRightPanel((current) => (current === 'major' ? null : current))}
                onMajorFirstLoadResolved={handleMajorFirstLoadResolved}
                minorPanelOpen={minorPanelOpen}
                onOpenMinorPanel={() => setActiveRightPanel((current) => (current === 'minor' ? null : 'minor'))}
                onCloseMinorPanel={() => setActiveRightPanel((current) => (current === 'minor' ? null : current))}
                onMinorFirstLoadResolved={handleMinorFirstLoadResolved}
              />
            ) : screen === 'intake' ? (
              <IntakeBoard
                key="intake"
                initialProfile={uploadSeed ?? profile}
                onSaved={handleProfileSaved}
                onBack={hasConversation ? () => setScreen('conversation') : undefined}
              />
            ) : (
              <WelcomeScreen
                key="welcome"
                input={input}
                renderComposer={(example) => renderComposer('hero', example)}
                onResumeFromFile={handleResumeFromFile}
                onStartIntake={handleStartIntake}
              />
            )}
          </AnimatePresence>
          {summary && <SummaryPanel summary={summary} onClose={() => setSummary(null)} />}
        </main>
      </div>
    </PrivacyGate>
  );
}
