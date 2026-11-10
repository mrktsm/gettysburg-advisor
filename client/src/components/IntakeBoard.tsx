import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ArrowLeft, ArrowRight, Upload } from 'lucide-react';
import { cn } from '../lib/utils';
import { ClassYearField, CoursesField, InterestsField, MajorsMinorsField } from './ProfileFields';
import { fetchCatalogs, getRememberedEmailUsername, parseIntakeExport, rememberEmailUsername, sendIntakeExportEmail, submitProfile } from '../session/intake';
import type { Catalogs, CourseSelection, Profile, ProfileSeed, ProgramSelection } from '../session/intake';

/** Same cap as `WelcomeScreen.tsx`'s own upload picker — an exported intake
 * file is tiny text, so anything past this is clearly not one. */
const MAX_UPLOAD_BYTES = 256 * 1024;

/** Strips a trailing "@gettysburg.edu" (case-insensitively) so an uploaded
 * export's full address can pre-fill just the username portion of the
 * split input below. Anything not ending in that domain is left alone —
 * the student simply retypes it, same as a file with no `email` at all. */
function usernameFromEmail(email: string | undefined): string {
  if (!email) return '';
  return email.replace(/@gettysburg\.edu$/i, '');
}

type IntakeBoardProps = {
  /** The saved profile to resume from, or a client-parsed emailed-export
   * file to resume from instead (spec-1-7 — takes precedence when both are
   * available, see `App.tsx`), or null for a never-saved one. Only the
   * `ProfileSeed` fields are ever read off this. */
  initialProfile: ProfileSeed | null;
  onSaved: (profile: Profile) => void;
  /** Present only for the mid-conversation "Complete your profile" re-entry —
   * a way back to the conversation without completing intake. */
  onBack?: () => void;
};

/** One board, every field visible at once (not a wizard). Class year and a
 * Gettysburg email are the two mandatory fields; Continue is disabled until
 * both are filled in. On a successful save, a small popup (not a full
 * screen) asks whether to email a copy of the answers — "Later" moves on
 * immediately; "Yes" fires the send in the background and moves on just as
 * immediately, never waiting on or showing the send's own result (a
 * failure is still reported server-side in logs; see `sendIntakeExportEmail`).
 * Composed from `ProfileFields.tsx`'s shared field sections, which
 * `ProfilePanel` (spec-1-4) also composes, so the underlying `CatalogSearch`
 * wiring, declared/intended and completed/current toggles, department
 * filter, and dedupe-on-add logic live in one place, not two. */
export function IntakeBoard({ initialProfile, onSaved, onBack }: IntakeBoardProps) {
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  // Optional, free-typed, collected only here — never shown or editable in
  // "My Profile" (a later profile edit there just forwards whatever was
  // saved here, unchanged). Used to customize the "My Profile" trigger
  // pill to "{name}'s Profile" once set (see App.tsx/Conversation.tsx).
  const [name, setName] = useState(initialProfile?.name ?? '');
  const [classYear, setClassYear] = useState<string | null>(initialProfile?.class_year ?? null);
  const [interests, setInterests] = useState<string[]>(initialProfile?.interests ?? []);
  const [majors, setMajors] = useState<ProgramSelection[]>(initialProfile?.majors ?? []);
  const [minors, setMinors] = useState<ProgramSelection[]>(initialProfile?.minors ?? []);
  const [courses, setCourses] = useState<CourseSelection[]>(initialProfile?.courses ?? []);
  const [department, setDepartment] = useState('');
  // Only the part before "@gettysburg.edu" — the domain is fixed, not
  // editable, so the full address is always derived, never typed whole.
  // Pre-filled from an uploaded export's own `email` when it has one,
  // otherwise from whatever was last typed anywhere this tab (the intake
  // board and "My Profile"'s export button share the same remembered
  // value — see `session/intake.ts`).
  const [emailUsername, setEmailUsername] = useState(
    () => usernameFromEmail(initialProfile?.email) || getRememberedEmailUsername(),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // True while a picked file is being read/parsed — disables the trigger so
  // a rapid second pick can't race the first one's `await file.text()`.
  const [uploading, setUploading] = useState(false);
  // Set once the save itself succeeds — shows the small "send a copy?"
  // popup over the board; either choice there calls `onSaved` right away.
  const [savedProfile, setSavedProfile] = useState<Profile | null>(null);
  // `saving` isn't visible until the next render, so a second rapid click
  // could still read the stale `false` — these refs are synchronous and
  // close that gap, same pattern as the popup's own finish guard below.
  const savingRef = useRef(false);
  const finishedRef = useRef(false);

  // Keeps the shared remembered value in sync with `emailUsername` however
  // it got set — typed, or pre-filled from an uploaded export's `email` —
  // so a value that arrived via upload (never touching the `onChange`
  // handler below) is still remembered for "My Profile"'s export button.
  useEffect(() => {
    if (emailUsername.trim()) rememberEmailUsername(emailUsername.trim());
  }, [emailUsername]);

  useEffect(() => {
    let cancelled = false;
    fetchCatalogs()
      .then((loaded) => {
        if (!cancelled) setCatalogs(loaded);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load majors, minors, and interests. Try refreshing.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const trimmedUsername = emailUsername.trim();
  // Catches a full external address (e.g. "jdoe@gmail.com") pasted into the
  // username field, which would otherwise silently become a malformed
  // double-domain address ("jdoe@gmail.com@gettysburg.edu") and only fail
  // later at send time with a generic message.
  const usernameInvalid = /[\s@]/.test(trimmedUsername);
  const email = trimmedUsername ? `${trimmedUsername}@gettysburg.edu` : '';

  const handleContinue = async () => {
    if (!classYear || !trimmedUsername || usernameInvalid || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const profile = await submitProfile({ classYear, name: name.trim() || null, interests, majors, minors, courses });
      // The save succeeded — the popup below asks about emailing a copy
      // next, rather than sending it automatically.
      setSavedProfile(profile);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your answers.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // "Yes": fire the send in the background (its own failure is handled
  // server-side, NFR-6 — nothing here waits on or surfaces the result) and
  // go straight to the conversation, same as "Later" does.
  const handleSendAndFinish = () => {
    if (finishedRef.current || !savedProfile) return;
    finishedRef.current = true;
    sendIntakeExportEmail(email).catch(() => {});
    onSaved(savedProfile);
  };

  const handleSkip = () => {
    if (finishedRef.current || !savedProfile) return;
    finishedRef.current = true;
    onSaved(savedProfile);
  };

  // Reads a previously-exported intake file and replaces every field on the
  // board with it, same shape-checking as `WelcomeScreen.tsx`'s own picker —
  // but from inside the board itself, for a student who got here without
  // picking a file first (or wants to restart from one mid-way through).
  const handleFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Always clear the input's own value — otherwise picking the same
    // (still-bad) file twice in a row wouldn't fire `onChange` again.
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("That file is too large to be an exported intake file — pick the one you were emailed.");
      return;
    }
    setUploading(true);
    try {
      const seed = parseIntakeExport(await file.text());
      setError(null);
      setName(seed.name ?? '');
      setClassYear(seed.class_year);
      setInterests(seed.interests);
      setMajors(seed.majors);
      setMinors(seed.minors);
      setCourses(seed.courses);
      if (seed.email) setEmailUsername(usernameFromEmail(seed.email));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That file could not be read.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <section className="soft-scroll absolute inset-0 overflow-y-auto px-4 py-10 md:px-8">
      <div className="mx-auto max-w-[720px] rounded-[40px] bg-white px-7 py-10 shadow-[0_10px_30px_rgb(1_14_36/0.06)] md:rounded-[48px] md:px-14 md:py-12">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            disabled={saving}
            className="mb-6 flex items-center gap-1.5 font-ui text-[15px] text-gburg-blue hover:underline disabled:cursor-not-allowed disabled:text-gburg-gray disabled:no-underline"
          >
            <ArrowLeft className="h-4 w-4" /> Back to conversation
          </button>
        )}

        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <p className="font-ui text-[14px] font-medium text-gburg-gray">A few quick questions</p>
          <input ref={fileInputRef} type="file" accept="application/json,.json" className="hidden" onChange={handleFileChosen} />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={saving || uploading}
            className="flex items-center gap-1.5 rounded-full border-[1.5px] border-gburg-blue bg-white px-4 py-2 font-ui text-[13px] font-medium text-gburg-blue transition-colors hover:bg-gburg-sand disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Reading file…' : 'Upload your profile'}
          </button>
        </div>

        <div className="mb-9">
          <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
            What's your name?
          </h2>
          <p className="mb-4 font-ui text-[13px] text-gburg-gray">
            Optional — just used to personalize things like the "My Profile" button.
          </p>
          <input
            type="text"
            aria-label="Your name"
            value={name}
            disabled={saving}
            onChange={(event) => setName(event.target.value)}
            className="max-w-sm rounded-2xl border-[1.5px] border-gburg-blue bg-white px-4 py-2.5 font-ui text-[16px] text-gburg-ink outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div className="mb-9">
          <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
            What is your Gettysburg email?
          </h2>
          <p className="mb-4 font-ui text-[13px] text-gburg-gray">
            Required — once you're done, we'll ask if you'd like a copy emailed to you.
          </p>
          <div className="flex max-w-sm items-center overflow-hidden rounded-2xl border-[1.5px] border-gburg-blue bg-white focus-within:outline-none">
            <input
              type="text"
              inputMode="email"
              aria-label="Gettysburg email username — your address will be this plus @gettysburg.edu"
              placeholder="username"
              value={emailUsername}
              disabled={saving}
              onChange={(event) => setEmailUsername(event.target.value)}
              className="min-w-0 flex-1 bg-transparent px-4 py-2.5 font-ui text-[16px] text-gburg-blue placeholder:text-gburg-gray/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            <span className="shrink-0 pr-4 font-ui text-[16px] text-gburg-gray">@gettysburg.edu</span>
          </div>
          {usernameInvalid && (
            <p role="alert" className="mt-2 font-ui text-[13px] text-red-700">
              Enter just your username, not a full email address — the @gettysburg.edu part is added for you.
            </p>
          )}
        </div>

        <ClassYearField classYear={classYear} onSelect={setClassYear} />
        <MajorsMinorsField catalogs={catalogs} majors={majors} setMajors={setMajors} minors={minors} setMinors={setMinors} />
        <InterestsField catalogs={catalogs} interests={interests} setInterests={setInterests} />
        <CoursesField catalogs={catalogs} courses={courses} setCourses={setCourses} department={department} setDepartment={setDepartment} />

        {error && (
          <p role="alert" className="mb-6 font-ui text-[14px] text-red-700">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleContinue}
            disabled={!classYear || !trimmedUsername || usernameInvalid || saving}
            className={cn(
              'flex items-center gap-2 rounded-full px-7 py-3.5 font-ui text-[17px] font-medium text-white transition-colors',
              classYear && trimmedUsername && !usernameInvalid && !saving
                ? 'bg-gburg-blue hover:bg-[#0a3f87]'
                : 'cursor-not-allowed bg-gburg-blue/40',
            )}
          >
            {saving ? 'Saving…' : 'Continue'} <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* A small popup, not a full page — the board underneath stays as it
          was; this just asks one question before handing off to `onSaved`. */}
      {savedProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-[0_20px_50px_rgb(1_14_36/0.2)]">
            <h2 className="mb-1 font-serif text-[19px] font-normal tracking-[-0.01em] text-gburg-blue">
              Send a copy of your answers to {email}?
            </h2>
            <p className="mb-5 font-ui text-[13px] text-gburg-gray">
              You can use it to pick up where you left off on a later visit.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={handleSkip}
                className="rounded-full border-[1.5px] border-gburg-blue px-5 py-2.5 font-ui text-[15px] font-medium text-gburg-blue transition-colors hover:bg-gburg-sand"
              >
                Later
              </button>
              <button
                type="button"
                onClick={handleSendAndFinish}
                className="rounded-full bg-gburg-blue px-6 py-2.5 font-ui text-[15px] font-medium text-white transition-colors hover:bg-[#0a3f87]"
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
