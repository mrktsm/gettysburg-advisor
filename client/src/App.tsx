import { useEffect, useState } from 'react';
import type { CourseRef } from './types/course';
import { AnimatePresence } from 'framer-motion';
import { LogOut } from 'lucide-react';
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
import { coursePreviewMessages } from './chat/coursePreview';
import { SKIP_INTAKE, USING_MOCK_BACKEND } from './config';
import { endSession, ensureSession } from './session/session';
import { onSessionChanged, onSessionExpired } from './session/sessionEvents';
import { fetchProfile } from './session/intake';
import type { Profile, ProfileSeed } from './session/intake';
import { getToken } from './session/tokenStorage';
import { loadChat } from './session/tabState';

/** `?preview=courses` (or `plan`, with a sample plan open) opens a canned conversation with a course list, for working on its design. */
const isCoursePreview = ['courses', 'plan'].includes(new URLSearchParams(window.location.search).get('preview') ?? '');
// Neither a real backend to open a session against, so the privacy-notice gate is skipped.
const privacyGateEnabled = !USING_MOCK_BACKEND && !isCoursePreview;

/** Welcome → Intake → Conversation, replacing the old two-state toggle. */
type Screen = 'welcome' | 'intake' | 'conversation';

/** Which of the right-edge panels is open, if any — mutually exclusive by
 * construction (spec-3-2 amendment): opening one sets this to that value,
 * which by itself closes whichever the other was. `'major'` (spec-4-4) and
 * `'minor'` (spec-4-5) are further values in this same union, not
 * standalone booleans. */
type RightPanel = 'profile' | 'curriculum' | 'major' | 'minor' | null;

export default function App() {
  const [input, setInput] = useState('');
  // A course from the list attached to the next message (the chip in the composer).
  const [attachment, setAttachment] = useState<CourseRef | null>(null);
  const [composerFocus, setComposerFocus] = useState(0);
  // A preview opens on its canned conversation, past the welcome screen.
  const [screen, setScreen] = useState<Screen>(() => isCoursePreview || (privacyGateEnabled && loadChat(getToken())?.messages.length) ? 'conversation' : 'welcome');
  const [endingSession, setEndingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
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
  const { messages, status, tool, error, send, stop, retry, edit, reset } = useChat(
    isCoursePreview ? mockClient : chatClient,
    isCoursePreview ? coursePreviewMessages : undefined,
    setProfile,
    privacyGateEnabled,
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
      setInput('');
      setAttachment(null);
      setSessionError(null);
      setProfile(null);
      setProfileLoaded(true);
      setScreen('welcome');
      // Otherwise either panel can silently reappear next time the
      // conversation screen remounts, without the student having clicked
      // its trigger.
      setActiveRightPanel(null);
      setUploadSeed(null);
    };
    const unsubscribe = onSessionExpired(clear);
    const unchanged = onSessionChanged(clear);
    return () => { unsubscribe(); unchanged(); };
  }, [reset]);

  // Typed or clicked-suggestion, with a profile or without one: every
  // submission goes straight to the conversation. Intake is reached only
  // through an explicit "Complete your profile" action (or resuming from an
  // uploaded file), never as a detour forced on a typed question.
  const handleSubmit = (text: string) => {
    if (endingSession) return;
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

  const handleEndSession = async () => {
    if (endingSession) return;
    stop();
    setEndingSession(true);
    setSessionError(null);
    try { await endSession(); }
    catch (cause) { setSessionError(cause instanceof Error ? cause.message : 'Could not end the session.'); }
    finally { setEndingSession(false); }
  };

  const renderComposer = (variant: 'hero' | 'docked', suggestion?: string) => (
    <Composer
      busy={endingSession}
      value={input}
      isStreaming={status === 'streaming'}
      placeholder="Ask anything…"
      suggestion={suggestion}
      variant={variant}
      attachment={variant === 'docked' ? attachment : null}
      onRemoveAttachment={() => setAttachment(null)}
      focusKey={composerFocus}
      onChange={setInput}
      onSubmit={handleSubmit}
      onStop={stop}
    />
  );

  const sessionActions = privacyGateEnabled ? (
    <div className="relative flex items-center gap-2">
      {sessionError && <p role="alert" className="absolute right-0 top-full mt-2 w-64 rounded-lg bg-white p-3 text-sm text-red-700 shadow">{sessionError}</p>}
      <button type="button" aria-label={endingSession ? 'Ending session' : 'End session'} title="End session"
        disabled={endingSession} onClick={() => { void handleEndSession(); }}
        className="flex h-10 items-center gap-2 rounded-full border border-gburg-ink/15 bg-white px-3 text-xs text-gburg-ink hover:bg-stone-50 disabled:opacity-50">
        <LogOut aria-hidden="true" className="h-4 w-4" />
        <span className="hidden sm:inline">{endingSession ? 'Ending session…' : 'End session'}</span>
      </button>
    </div>
  ) : null;

  return (
    <PrivacyGate enabled={privacyGateEnabled && !SKIP_INTAKE}>
      <div className="h-screen w-full overflow-hidden bg-white font-sans text-gburg-ink">
        <main className="relative h-full overflow-hidden bg-white">
          {screen !== 'conversation' && <div className="absolute right-4 top-3 z-40">{sessionActions}</div>}
          <AnimatePresence initial={false} mode="popLayout">
            {screen === 'conversation' ? (
              <Conversation
                key="conversation"
                sessionActions={sessionActions}
                persistSession={privacyGateEnabled}
                turns={turns}
                title={title}
                activity={activity}
                error={error}
                onRetry={retry}
                onAsk={send}
                onEdit={edit}
                isStreaming={status === 'streaming'}
                onAttach={setAttachment}
                onFocusComposer={() => setComposerFocus((n) => n + 1)}
                composer={renderComposer('docked')}
                actions={<PlanPdfButton studentName={profile?.name ?? null} hasProfile={profile !== null} />}
                studentName={profile?.name ?? null}
                hasProfile={profile !== null}
                profileIncomplete={!SKIP_INTAKE && profileLoaded && profile === null}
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
        </main>
      </div>
    </PrivacyGate>
  );
}
