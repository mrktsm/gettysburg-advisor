import { useEffect, useState, type ClipboardEvent } from 'react';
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
import { PlanPdfButton } from './components/PlanPdfButton';
import { PrivacyGate } from './components/PrivacyNotice';
import { mockClient } from './chat/mockClient';
import { coursePreviewMessages, previewPlan } from './chat/coursePreview';
import { isClassDemo, isReadyClassDemo, isCoursePreview, isPlanPreview, isPlannerDemo, isDropAreaPreview, usePreviewMock } from './chat/preview';
import { createPlannerDemo } from './chat/plannerDemo';
import { classDemoClient, classDemoProfile, createClassDemo, nextClassDemoPrompt } from './chat/classDemo';
import { usePlanner } from './chat/usePlanner';
import { SKIP_INTAKE, USING_MOCK_BACKEND } from './config';
import { ensureSession } from './session/session';
import { onSessionChanged, onSessionExpired } from './session/sessionEvents';
import { fetchProfile, isProfileComplete } from './session/intake';
import type { Profile, ProfileSeed } from './session/intake';
import { getToken } from './session/tokenStorage';
import { loadChat, loadPlan } from './session/tabState';
import { TooltipPreview } from './components/TooltipPreview';

// Neither a real backend to open a session against, so the privacy-notice gate is skipped.
const privacyGateEnabled = !USING_MOCK_BACKEND && !isCoursePreview && !isClassDemo;

/** Welcome → Intake → Conversation, replacing the old two-state toggle. */
type Screen = 'welcome' | 'intake' | 'conversation';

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
  const [demoSeed] = useState(() => {
    if (isClassDemo) return createClassDemo(isReadyClassDemo);
    return isPlannerDemo ? createPlannerDemo() : null;
  });
  const [input, setInput] = useState('');
  // A course from the list attached to the next message (the chip in the composer).
  const [attachment, setAttachment] = useState<CourseRef | null>(null);
  const [composerFocus, setComposerFocus] = useState(0);
  // A preview opens on its canned conversation, past the welcome screen.
  const [screen, setScreen] = useState<Screen>(() => isReadyClassDemo || isCoursePreview || (privacyGateEnabled && loadChat(getToken())?.messages.length) ? 'conversation' : 'welcome');
  const [profile, setProfile] = useState<Profile | null>(isClassDemo ? classDemoProfile : null);
  // A client-side-parsed emailed-export file (spec-1-7), picked on the
  // Welcome screen — takes precedence over `profile` when `IntakeBoard`
  // opens, since choosing a file is a deliberate "resume from this instead"
  // action. Not persisted anywhere beyond that one open (no localStorage,
  // no draft).
  const [uploadSeed, setUploadSeed] = useState<ProfileSeed | null>(null);
  // Mirrors whatever's currently typed into the Intake Board, so a trip away from it (the
  // browser's back button returning to the Welcome screen, see the popstate handler below) and
  // back doesn't lose it to a remount — `IntakeBoard` itself only seeds its fields from
  // `initialProfile` once, on mount. Cleared once the profile actually saves.
  const [draftProfile, setDraftProfile] = useState<ProfileSeed | null>(null);
  // Which right-edge panel ("My Profile" or "Gettysburg Curriculum") is
  // open, if any — mutually exclusive by construction (spec-3-2 amendment,
  // reversing the original "both can be open at once"). Lives here, not
  // inside `Conversation`/the panels themselves — `Conversation` only
  // renders while `screen === 'conversation'` (unmounting/remounting on
  // every trip through the intake board), while `App` itself persists for
  // the whole session; state living lower down would reset on every
  // remount and could re-auto-open a panel the student deliberately closed.
  const [activeRightPanel, setActiveRightPanel] = useState<RightPanel>(null);
  // True only when the My Profile panel was opened via the "Complete your
  // profile" nudge (the empty-state disclosure or a turn's inline CTA) —
  // never via the persistent "My Profile" trigger pill. Lets `ProfilePanel`
  // show the same "needs a major/course" validation `IntakeBoard` shows,
  // without nagging a student who opened their own already-fine profile
  // just to look at it.
  const [profileCompletionPrompted, setProfileCompletionPrompted] = useState(false);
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
  const [restoredPlan] = useState(() => privacyGateEnabled ? loadPlan(getToken()) : null);
  const planner = usePlanner(
    demoSeed?.entries ?? restoredPlan?.entries ?? (isPlanPreview ? previewPlan : []),
    isPlanPreview || (isReadyClassDemo && window.matchMedia('(min-width: 1024px)').matches),
    demoSeed?.term ?? restoredPlan?.term ?? (isPlanPreview ? 'Fall 2026' : null),
  );
  const resetPlanner = planner.reset;
  const { messages, status, tool, error, send, stop, retry, edit, reset, retentionStatus, retrySave } = useChat(
    isClassDemo ? classDemoClient : usePreviewMock ? mockClient : chatClient,
    demoSeed?.messages ?? (isCoursePreview ? coursePreviewMessages : undefined),
    setProfile,
    privacyGateEnabled,
    {
      getPlanner: planner.getSnapshot,
      onPlanner: (event) => {
        planner.apply(event);
        if (event.planner.open) setActiveRightPanel(null);
      },
    },
  );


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
        const token = await ensureSession();
        const loaded = await fetchProfile();
        if (!cancelled && getToken() === token) setProfile(loaded);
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
    const clear = () => {
      reset();
      resetPlanner();
      setInput('');
      setAttachment(null);
      setProfile(null);
      setProfileLoaded(true);
      setScreen('welcome');
      // Otherwise either panel can silently reappear next time the
      // conversation screen remounts, without the student having clicked
      // its trigger.
      setActiveRightPanel(null);
      setUploadSeed(null);
      setDraftProfile(null);
    };
    const unsubscribe = onSessionExpired(clear);
    const unchanged = onSessionChanged(clear);
    return () => { unsubscribe(); unchanged(); };
  }, [reset, resetPlanner]);

  // The Intake Board has no URL of its own, so the browser's back button would otherwise just
  // leave the app (or land on whatever page preceded it). Pushing a history entry the moment it
  // opens gives back a real, expected action: return to the Welcome screen, same as the board's
  // own "back" button would for a student who never had a conversation going.
  useEffect(() => {
    if (screen === 'intake') window.history.pushState({ appScreen: 'intake' }, '');
  }, [screen]);
  useEffect(() => {
    const onPopState = () => setScreen((current) => (current === 'intake' ? 'welcome' : current));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Typed or clicked-suggestion, with a profile or without one: every
  // submission goes straight to the conversation. Intake is reached only
  // through an explicit "Complete your profile" action (or resuming from an
  // uploaded file), never as a detour forced on a typed question.
  const handleSubmit = (text: string) => {
    const courseContext = attachment ?? undefined;
    setInput('');
    setAttachment(null);
    setScreen('conversation');
    send(text, courseContext);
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
    setDraftProfile(null);
    setScreen('conversation');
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

  const handleDemoPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (status === 'streaming') {
      event.preventDefault();
      return;
    }
    const prompt = nextClassDemoPrompt(turns, attachment);
    if (!prompt) return;
    event.preventDefault();
    setInput(prompt);
  };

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
      onChange={setInput}
      onPaste={isClassDemo ? handleDemoPaste : undefined}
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
                retentionStatus={retentionStatus}
                onRetrySave={retrySave}
                persistSession={privacyGateEnabled}
                turns={turns}
                title={title}
                activity={activity}
                error={error}
                onRetry={retry}
                onAsk={(text, options) => send(text, undefined, options)}
                onEdit={edit}
                isStreaming={status === 'streaming'}
                onAttach={setAttachment}
                onFocusComposer={() => setComposerFocus((n) => n + 1)}
                composer={renderComposer('docked')}
                actions={<PlanPdfButton studentName={profile?.name ?? null} hasProfile={profile !== null} />}
                studentName={profile?.name ?? null}
                hasProfile={profile !== null}
                profileIncomplete={!isPlannerDemo && !SKIP_INTAKE && profileLoaded && !isProfileComplete(profile)}
                onCompleteProfile={() => {
                  setProfileCompletionPrompted(true);
                  setActiveRightPanel('profile');
                }}
                profileCompletionPrompted={profileCompletionPrompted}
                profileName={profile?.name ?? null}
                profilePanelOpen={profilePanelOpen}
                // Toggles: clicking the trigger while its own panel is already
                // open closes it, same as the close button would — clicking
                // it while the *other* panel is open switches to this one
                // (closing that one by construction, same as before). Always
                // the plain "My Profile" entry point, never the completion
                // nudge, so it never shows that panel's "needs a major/course"
                // validation.
                onOpenProfilePanel={() => {
                  setProfileCompletionPrompted(false);
                  setActiveRightPanel((current) => (current === 'profile' ? null : 'profile'));
                }}
                onCloseProfilePanel={() => setActiveRightPanel((current) => (current === 'profile' ? null : current))}
                onProfileSaved={setProfile}
                profile={profile}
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
                onCloseAnyRightPanel={() => setActiveRightPanel(null)}
              />
            ) : screen === 'intake' ? (
              <IntakeBoard
                key="intake"
                initialProfile={draftProfile ?? uploadSeed ?? profile}
                onDraftChange={setDraftProfile}
                onSaved={handleProfileSaved}
                onBack={() => setScreen(hasConversation ? 'conversation' : 'welcome')}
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
        </main>
      </div>
    </PrivacyGate>
  );
}
