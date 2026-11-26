import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Upload, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { CoursesField, InterestsField, MajorsMinorsField } from './ProfileFields';
import { CLASS_YEARS, CLASS_YEARS_REQUIRING_COURSES, INCOMING_STUDENT_CLASS_YEAR } from '../session/classYears';
import { apiFetch } from '../lib/apiFetch';
import {
  fetchCatalogs,
  getRememberedEmailUsername,
  parseIntakeExport,
  rememberEmailUsername,
  sendIntakeExportEmail,
  submitProfile,
} from '../session/intake';
import type { Catalogs, CourseSelection, Profile, ProgramSelection } from '../session/intake';

/** Same cap as `WelcomeScreen.tsx`'s own upload picker -- an exported
 * intake file is tiny text, so anything past this is clearly not one. */
const MAX_UPLOAD_BYTES = 256 * 1024;

/** Strips a trailing "@gettysburg.edu" (case-insensitively), matching
 * `IntakeBoard.tsx`'s own helper of the same name -- not shared from there
 * since it's a one-line regex, not worth a cross-file import for. */
function usernameFromEmail(email: string | undefined): string {
  if (!email) return '';
  return email.replace(/@gettysburg\.edu$/i, '');
}

/**
 * Unlike the shared `fetchProfile()` (used as-is by `App.tsx` — its
 * "no profile yet" contract stays untouched), a non-ok response here must
 * not look like a genuine empty profile: hydrating every field empty on a
 * transient failure and then autosaving would silently overwrite the
 * student's real saved profile the moment they touch anything.
 */
async function loadProfileOrThrow(): Promise<Profile | null> {
  const response = await apiFetch('/intake/profile');
  if (!response.ok) throw new Error('Could not load your profile. Try reopening the panel.');
  const body: { status: 'ok'; profile: Profile | null } | { status: 'error'; message: string } = await response.json();
  if (body.status !== 'ok') throw new Error(body.message || 'Could not load your profile. Try reopening the panel.');
  return body.profile;
}


/** Matches `CourseDetailsPanel`'s breakpoint exactly: side panel beside the
 * chat on wide screens, modal bottom sheet on narrow. A separate
 * implementation of the same pattern (spec-1-4) — not imported from there,
 * to keep this story's regression surface off the already-shipped,
 * already-reviewed course panel. */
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

const EASE = [0.22, 1, 0.36, 1] as const;

/** How long a blur waits before closing, so a click on an option (which
 * blurs the trigger first) still registers -- same pattern as
 * `DepartmentDropdown`/`CatalogSearch`'s own blur-close timers. */
const CLASS_YEAR_BLUR_CLOSE_MS = 120;

/** A click-to-open listbox styled like `CatalogSearch`'s own suggestion
 * list (rounded white panel, `gburg-sand` hover highlight) instead of a
 * native `<select>`, whose open popup is the browser's own unstylable
 * chrome and so never matches the rest of the app's look. Only five fixed
 * options, so no type-to-filter the way `DepartmentDropdown` needs. */
function ClassYearDropdown({ value, onChange }: { value: string | null; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(() => Math.max(CLASS_YEARS.indexOf(value ?? ''), 0));
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeSoon = () => {
    closeTimer.current = setTimeout(() => setOpen(false), CLASS_YEAR_BLUR_CLOSE_MS);
  };
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  const openAt = (index: number) => {
    setHighlightedIndex(index);
    setOpen(true);
  };

  const pick = (label: string) => {
    onChange(label);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveHighlight = (delta: 1 | -1) => {
    if (!open) {
      openAt(Math.max(CLASS_YEARS.indexOf(value ?? ''), 0));
      return;
    }
    setHighlightedIndex((current) => Math.min(Math.max(current + delta, 0), CLASS_YEARS.length - 1));
  };

  return (
    <div className="relative min-w-0 flex-1">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Class year"
        onClick={() => (open ? setOpen(false) : openAt(Math.max(CLASS_YEARS.indexOf(value ?? ''), 0)))}
        onBlur={closeSoon}
        onFocus={cancelClose}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveHighlight(1);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveHighlight(-1);
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (open) pick(CLASS_YEARS[highlightedIndex]);
            else openAt(Math.max(CLASS_YEARS.indexOf(value ?? ''), 0));
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
        className="flex w-full items-center justify-between gap-1.5 rounded-2xl border-[1.5px] border-gburg-blue bg-white px-4 py-2.5 font-ui text-[15px] text-gburg-ink outline-none"
      >
        <span className={value ? 'text-gburg-ink' : 'text-gburg-gray'}>{value ?? 'Select…'}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-gburg-gray" />
      </button>
      {open && (
        <div
          // onMouseDown (not onClick) fires before the trigger's onBlur, so a
          // row click registers before the blur-close timer hides the list.
          onMouseDown={(event) => event.preventDefault()}
          role="listbox"
          aria-label="Class year"
          className="absolute left-0 top-full z-10 mt-2 w-full overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-[0_8px_24px_rgb(1_14_36/0.08)]"
        >
          {CLASS_YEARS.map((label, index) => (
            <button
              key={label}
              type="button"
              role="option"
              aria-selected={value === label}
              onClick={() => pick(label)}
              onMouseEnter={() => setHighlightedIndex(index)}
              className={cn(
                'block w-full px-4 py-2.5 text-left font-ui text-[15px] text-gburg-ink hover:bg-gburg-sand',
                (value === label || highlightedIndex === index) && 'bg-gburg-sand',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type ProfilePayload = {
  classYear: string | null;
  name: string | null;
  interests: string[];
  majors: ProgramSelection[];
  minors: ProgramSelection[];
  courses: CourseSelection[];
};

type ProfilePanelProps = {
  open: boolean;
  onClose: () => void;
  /** Propagates every successful autosave up, so `App`'s profile state (and
   * so `ProfileDisclosure`'s visibility) stays current without a re-fetch. */
  onProfileSaved: (profile: Profile) => void;
  /** The session's current saved profile, as `App.tsx` sees it -- the same
   * value this panel's own `onProfileSaved` feeds back up. A change that
   * arrives from elsewhere while this panel is open (the chat's own
   * `update_profile` tool firing mid-conversation) is resynced into this
   * panel's fields live, instead of only showing up the next time it's
   * reopened. */
  profile?: Profile | null;
  /** Lets this panel nudge the conversation forward after a real edit —
   * same `send`/`useChat` entry point `CourseRecommendations`' "Suggest
   * more courses" button uses, via the same `silent` flag so the nudge
   * never appears as a typed student bubble. Optional so existing tests
   * that don't care about this behavior can omit it. */
  onAsk?: (text: string, options?: { silent?: boolean }) => void;
  /** Whether the conversation already has at least one message. Firing the
   * on-close nudge before anything has been said would just be a stray
   * unprompted reply with nothing to continue. */
  hasConversation?: boolean;
  /** True only when this open came from the "Complete your profile" nudge,
   * never the plain "My Profile" trigger — shows the same "needs a
   * major/course" validation `IntakeBoard` shows for Sophomore/Junior/Senior,
   * instead of silently saying nothing the way a student just checking an
   * already-fine profile should see. */
  requireCompletion?: boolean;
};

/**
 * The non-blocking "My Profile" panel (spec-1-4): side panel on wide
 * screens — conversation and composer stay fully interactive underneath,
 * same as `CourseDetailsPanel`'s side layout — modal bottom sheet on
 * narrow. Composes `ProfileFields.tsx`'s shared sections, fetching its own
 * catalogs and current profile every time it opens (never lifted/shared —
 * this and `IntakeBoard` are never mounted at once). Autosaves every
 * add/remove/toggle immediately; there is no Save button.
 */
export function ProfilePanel({
  open, onClose, onProfileSaved, profile = null, onAsk, hasConversation = false, requireCompletion = false,
}: ProfilePanelProps) {
  const layout: 'side' | 'sheet' = useMediaQuery(WIDE_QUERY) ? 'side' : 'sheet';

  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [classYear, setClassYear] = useState<string | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [majors, setMajors] = useState<ProgramSelection[]>([]);
  const [minors, setMinors] = useState<ProgramSelection[]>([]);
  const [courses, setCourses] = useState<CourseSelection[]>([]);
  const [department, setDepartment] = useState('');

  // An incoming student hasn't enrolled yet, so nothing is really
  // "declared" — every major/minor pick is forced to "intended" (both
  // going forward, via `MajorsMinorsField`'s own `classYear` prop, and
  // retroactively here, so flipping to this class year doesn't leave an
  // already-"declared" pick stranded out of sync with it). A Senior is the
  // opposite case for majors only (not minors) — forced to "declared"
  // instead, since they're expected to have settled on one by then. Both
  // feed the autosave effect below the same as any other edit would.
  useEffect(() => {
    if (classYear === INCOMING_STUDENT_CLASS_YEAR) {
      const toIntended = (list: ProgramSelection[]) =>
        list.some((entry) => entry.status !== 'intended')
          ? list.map((entry) => ({ ...entry, status: 'intended' as const }))
          : list;
      setMajors(toIntended);
      setMinors(toIntended);
      return;
    }
    if (classYear === 'Senior') {
      setMajors((current) =>
        current.some((entry) => entry.status !== 'declared')
          ? current.map((entry) => ({ ...entry, status: 'declared' as const }))
          : current,
      );
    }
  }, [classYear]);
  // False until the open-fetch (catalogs + current profile) resolves — the
  // autosave effect below must never fire on that initial hydration.
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // "Send profile to email": sends the currently-saved profile to a
  // Gettysburg address via the same `POST /intake/export-email` the
  // intake board's post-save popup calls. The username is shared with the
  // intake board via `getRememberedEmailUsername`/`rememberEmailUsername`
  // (session/intake.ts) — type it once anywhere, never retype it this tab.
  const [exportOpen, setExportOpen] = useState(false);
  const [exportUsername, setExportUsername] = useState(getRememberedEmailUsername);
  const [exportStep, setExportStep] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const exportingRef = useRef(false);

  // "Upload profile": resumes from a previously-emailed export file,
  // entirely client-side (AD-18, same parser `WelcomeScreen.tsx`'s own
  // upload picker uses) -- replaces every field below with the file's own
  // values, which the existing autosave effect then persists immediately,
  // same as any other edit in this panel (no separate review/confirm step).
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const closeRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // Guards overlapping autosaves the same way `IntakeBoard`'s `savingRef`
  // guards its one-shot Continue click, extended to a repeating autosave: a
  // save already in flight queues the next one instead of firing it
  // concurrently, so two rapid edits apply in the order made.
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  // The very next run of the autosave effect after a fresh load is the
  // fetch's own hydration, not a student edit — skip sending it.
  const skipNextSaveRef = useRef(false);
  const payloadRef = useRef<ProfilePayload | null>(null);
  // The `captured_at` of the last profile this panel's own fields already
  // reflect, whether from its own initial load, its own successful
  // autosave, or a prior external resync (see the effect below) --
  // distinguishes "the `profile` prop changed because we caused it" (a
  // no-op here) from "it changed because something else did" (a real
  // external update to resync from).
  const lastAppliedCapturedAtRef = useRef<string | null>(null);
  // Set true by a real, successful autosave (never the initial hydration
  // or an external resync -- both already skip `runSave` entirely). Read
  // once, on close, to decide whether to nudge the conversation forward --
  // not on every field change, which would fire mid-edit (e.g. partway
  // through adding several majors in a row) once per field instead of once
  // per visit.
  const changedThisOpenRef = useRef(false);
  // False whenever the panel is closed (or has just been told to close by a
  // session reset elsewhere) — a save already in flight at that moment must
  // not apply its result once it resolves, since it's answering for a
  // profile view that's no longer current.
  const aliveRef = useRef(false);
  // The profile's `name`. Editable here, but only shown at all when it was
  // still missing the moment this panel opened (`showNameField`, captured
  // once per open into its own state so the field never vanishes out from
  // under a student actively typing into it the instant it stops being
  // empty) — a student who already has one set still can't edit it here
  // (it's intake-only once set); one who doesn't can fill the gap without
  // having to go back through intake.
  //
  // Split into a live `nameDraft` (every keystroke, like `exportUsername`'s
  // own draft/committed split) and the committed `name` (only updated on
  // blur) -- `name`, not `nameDraft`, is what's in the autosave effect's
  // dependency array below, so typing a name doesn't save on every
  // keystroke the way every other field here deliberately never does
  // either ("never a keystroke", per that effect's own comment).
  const [name, setName] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [showNameField, setShowNameField] = useState(false);

  // Read the latest conversation callback without reloading the open editor
  // whenever its parent renders a new callback.
  const continueAfterEdit = useEffectEvent(() => {
    if (hasConversation) {
      onAsk?.('(I just updated my profile in the My Profile panel.)', { silent: true });
    }
  });

  useEffect(() => {
    if (!open) {
      // Closing is the one moment that counts as "done editing" -- a
      // single nudge per visit, only if something actually changed and
      // there's a conversation for it to continue.
      if (changedThisOpenRef.current) continueAfterEdit();
      changedThisOpenRef.current = false;
      aliveRef.current = false;
      setLoaded(false);
      // Reset every field back to default so a quick reopen can never show
      // (and let a student interact with) the previous session's stale
      // data while the fresh fetch is still in flight — the loading gate
      // below is keyed on `catalogs === null`, which must be true again.
      setCatalogs(null);
      setName(null);
      setNameDraft('');
      setShowNameField(false);
      setClassYear(null);
      setInterests([]);
      setMajors([]);
      setMinors([]);
      setCourses([]);
      setDepartment('');
      // The username itself is intentionally NOT reset here — it's
      // remembered across opens (sessionStorage), unlike every other field
      // above, which must never carry over a stale profile view.
      setExportOpen(false);
      setExportStep('idle');
      setExportMessage(null);
      setUploadError(null);
      return;
    }
    aliveRef.current = true;
    let cancelled = false;
    setError(null);
    // Re-read on every open, not just the first mount — `ProfilePanel`
    // itself stays mounted for the whole conversation (only `open` toggles
    // its visible render), so a `useState` initializer alone would only
    // ever see whatever was remembered at that one first mount.
    setExportUsername(getRememberedEmailUsername());
    Promise.all([fetchCatalogs(), loadProfileOrThrow()])
      .then(([loadedCatalogs, fetchedProfile]) => {
        if (cancelled) return;
        setCatalogs(loadedCatalogs);
        setName(fetchedProfile?.name ?? null);
        setNameDraft(fetchedProfile?.name ?? '');
        setShowNameField(!fetchedProfile?.name);
        setClassYear(fetchedProfile?.class_year ?? null);
        setInterests(fetchedProfile?.interests ?? []);
        setMajors(fetchedProfile?.majors ?? []);
        setMinors(fetchedProfile?.minors ?? []);
        setCourses(fetchedProfile?.courses ?? []);
        setDepartment('');
        lastAppliedCapturedAtRef.current = fetchedProfile?.captured_at ?? null;
        skipNextSaveRef.current = true;
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load your profile. Try reopening the panel.');
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const runSave = async () => {
    const payload = payloadRef.current;
    // Every field is optional — nothing here waits on any one of them before saving.
    if (!payload) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await submitProfile({
        classYear: payload.classYear,
        name: payload.name,
        interests: payload.interests,
        majors: payload.majors,
        minors: payload.minors,
        courses: payload.courses,
      });
      // Superseded: the panel closed (or a session reset closed it)
      // while this request was in flight — its result no longer applies.
      if (!aliveRef.current) return;
      setError(null);
      lastAppliedCapturedAtRef.current = saved.captured_at;
      changedThisOpenRef.current = true;
      onProfileSaved(saved);
    } catch (cause) {
      if (!aliveRef.current) return;
      setError(cause instanceof Error ? cause.message : 'Could not save your answers.');
    } finally {
      savingRef.current = false;
      setSaving(false);
      if (queuedRef.current) {
        queuedRef.current = false;
        if (aliveRef.current) runSave();
      }
    }
  };

  // Every completed add/remove/toggle — never a keystroke; `CatalogSearch`'s
  // typed query is its own local state, not these arrays — resubmits the
  // entire profile, exactly as `update_profile` requires (no partial-update
  // semantics; omitting a field would silently wipe it).
  useEffect(() => {
    if (!loaded) return;
    payloadRef.current = { classYear, name, interests, majors, minors, courses };
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    if (savingRef.current) {
      queuedRef.current = true;
      return;
    }
    runSave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, classYear, name, interests, majors, minors, courses]);

  // A profile change arriving from elsewhere (the chat's own
  // `update_profile` tool firing mid-conversation) while this panel is
  // already open — resyncs the fields to it live instead of only picking
  // it up the next time the panel is reopened. `captured_at` tells a real
  // external change apart from this panel's own save/load just now
  // feeding the same value back down through `App.tsx`'s `profile` state
  // (`lastAppliedCapturedAtRef` is set at both of those points above).
  // `skipNextSaveRef` keeps this resync itself from being autosaved right
  // back out as if it were a student edit.
  useEffect(() => {
    if (!open || !loaded || !profile) return;
    if (profile.captured_at === lastAppliedCapturedAtRef.current) return;
    lastAppliedCapturedAtRef.current = profile.captured_at;
    skipNextSaveRef.current = true;
    setName(profile.name ?? null);
    setNameDraft(profile.name ?? '');
    setClassYear(profile.class_year ?? null);
    setInterests(profile.interests ?? []);
    setMajors(profile.majors ?? []);
    setMinors(profile.minors ?? []);
    setCourses(profile.courses ?? []);
  }, [profile, open, loaded]);

  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      // Basic focus trap for the modal sheet only — the side panel is
      // non-modal, so Tab is free to leave it, same as `CourseDetailsPanel`.
      if (event.key !== 'Tab' || layout !== 'sheet') return;
      const container = sheetRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, layout]);

  const exportTrimmed = exportUsername.trim();
  // Same check as `IntakeBoard`'s — catches a full external address pasted
  // into the username field before it becomes a malformed double-domain one.
  const exportUsernameInvalid = /[\s@]/.test(exportTrimmed);
  const exportEmail = exportTrimmed ? `${exportTrimmed}@gettysburg.edu` : '';

  const handleSendExport = async () => {
    if (exportingRef.current || !exportTrimmed || exportUsernameInvalid) return;
    exportingRef.current = true;
    setExportStep('sending');
    try {
      const result = await sendIntakeExportEmail(exportEmail);
      setExportStep(result.status);
      setExportMessage(result.message ?? null);
    } catch (cause) {
      setExportStep('failed');
      setExportMessage(cause instanceof Error ? cause.message : 'Could not send the email.');
    } finally {
      exportingRef.current = false;
    }
  };

  const handleFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Always clear the input's own value — otherwise picking the same
    // (still-bad) file twice in a row wouldn't fire `onChange` again.
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("That file is too large to be an exported intake file — pick the one you were emailed.");
      return;
    }
    setUploading(true);
    try {
      const seed = parseIntakeExport(await file.text());
      setUploadError(null);
      // Full replace, same semantics as every field below already has —
      // the autosave effect persists this the instant these states change,
      // no separate review/confirm step (consistent with every other edit
      // in this panel never having one either). A whole-file replace is a
      // batch commit, not a keystroke, so `name` (not just `nameDraft`)
      // updates directly here, same as `handleNameBlur` does.
      setName(seed.name ?? null);
      setNameDraft(seed.name ?? '');
      setShowNameField(!seed.name);
      setClassYear(seed.class_year);
      setInterests(seed.interests);
      setMajors(seed.majors);
      setMinors(seed.minors);
      setCourses(seed.courses);
      setDepartment('');
      if (seed.email) {
        const username = usernameFromEmail(seed.email);
        if (username) {
          setExportUsername(username);
          rememberEmailUsername(username);
        }
      }
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : 'That file could not be read.');
    } finally {
      setUploading(false);
    }
  };

  // Commits `nameDraft` into the tracked `name` state on blur, not on
  // every keystroke -- `name` (not `nameDraft`) is what's in the autosave
  // effect's own dependency array, so this is the one point a typed name
  // actually triggers a save.
  const handleNameBlur = () => {
    const trimmed = nameDraft.trim();
    setName(trimmed || null);
  };

  const needsFullProfile = requireCompletion && Boolean(classYear && CLASS_YEARS_REQUIRING_COURSES.includes(classYear));
  const majorsRequired = needsFullProfile && majors.length === 0;
  const coursesRequired = needsFullProfile && courses.length === 0;

  const content = (
    <>
      <header className="profile-panel-head">
        <h2 id="profile-panel-title" className="profile-panel-title">My Profile</h2>
        <button ref={closeRef} type="button" aria-label="Close profile" onClick={onClose} className="profile-panel-close">
          <X aria-hidden="true" />
        </button>
      </header>

      <div className="profile-panel-body soft-scroll">
        {catalogs === null && !error && (
          <p className="font-ui text-[15px] text-gburg-gray">Loading your profile…</p>
        )}
        {catalogs !== null && (
          <>
            <div className="mb-6 flex flex-col items-start gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={handleFileChosen}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="flex items-center gap-1.5 rounded-full border-[1.5px] border-gburg-blue px-5 py-2.5 font-ui text-[15px] font-medium text-gburg-blue transition-colors hover:bg-gburg-sand disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Upload aria-hidden="true" className="h-4 w-4" />
                {uploading ? 'Reading file…' : 'Upload profile'}
              </button>
              {uploadError && (
                <p role="alert" className="font-ui text-[13px] text-red-700">{uploadError}</p>
              )}
            </div>

            {showNameField && (
              <div className="mb-9 flex items-center gap-3">
                <h2 className="shrink-0 font-serif text-[20px] font-normal tracking-[-0.01em] text-gburg-blue">
                  Name:
                </h2>
                <input
                  type="text"
                  aria-label="Your name"
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onBlur={handleNameBlur}
                  className="min-w-0 flex-1 rounded-2xl border-[1.5px] border-gburg-blue bg-white px-4 py-2.5 font-ui text-[15px] text-gburg-ink outline-none"
                />
              </div>
            )}

            <div className="mb-9 flex items-center gap-3">
              <h2 className="shrink-0 font-serif text-[20px] font-normal tracking-[-0.01em] text-gburg-blue">
                Class year:
              </h2>
              <ClassYearDropdown value={classYear} onChange={setClassYear} />
            </div>
            <MajorsMinorsField
              catalogs={catalogs} majors={majors} setMajors={setMajors} minors={minors} setMinors={setMinors}
              classYear={classYear} showIntro={false}
              afterMajors={
                majorsRequired && (
                  <p role="alert" className="-mt-4 mb-6 font-ui text-[13px] text-red-700">
                    {classYear}s need at least one declared or intended major on file.
                  </p>
                )
              }
            />
            <InterestsField catalogs={catalogs} interests={interests} setInterests={setInterests} heading="Area(s) of interest" dense />
            {classYear !== INCOMING_STUDENT_CLASS_YEAR && (
              <>
                <CoursesField
                  catalogs={catalogs} courses={courses} setCourses={setCourses} department={department} setDepartment={setDepartment}
                  pillColumns={1} heading="Course taken" showDepartmentFilter={false} pillsPosition="below" dense
                />
                {coursesRequired && (
                  <p role="alert" className="-mt-7 mb-9 font-ui text-[13px] text-red-700">
                    {classYear}s need at least one completed or current course on file.
                  </p>
                )}
              </>
            )}

            <div className="mt-2 border-t border-black/[0.06] pt-6">
              {!exportOpen ? (
                <button
                  type="button"
                  onClick={() => setExportOpen(true)}
                  className="rounded-full border-[1.5px] border-gburg-blue px-5 py-2.5 font-ui text-[15px] font-medium text-gburg-blue transition-colors hover:bg-gburg-sand"
                >
                  Send profile to email
                </button>
              ) : (
                <div>
                  <p className="mb-2 font-ui text-[13px] text-gburg-gray">
                    Email a copy of this profile to your Gettysburg address.
                  </p>
                  <div className="flex max-w-sm items-center overflow-hidden rounded-2xl border-[1.5px] border-gburg-blue bg-white">
                    <input
                      type="text"
                      inputMode="email"
                      aria-label="Gettysburg email username — your address will be this plus @gettysburg.edu"
                      placeholder="username"
                      value={exportUsername}
                      disabled={exportStep === 'sending'}
                      onChange={(event) => {
                        setExportUsername(event.target.value);
                        rememberEmailUsername(event.target.value);
                      }}
                      className="min-w-0 flex-1 bg-transparent px-4 py-2.5 font-ui text-[16px] text-gburg-blue placeholder:text-gburg-gray/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <span className="shrink-0 pr-4 font-ui text-[16px] text-gburg-gray">@gettysburg.edu</span>
                  </div>
                  {exportUsernameInvalid && (
                    <p role="alert" className="mt-2 font-ui text-[13px] text-red-700">
                      Enter just your username, not a full email address.
                    </p>
                  )}
                  {(exportStep === 'sent' || exportStep === 'failed') && exportMessage && (
                    <p role="alert" className="mt-2 font-ui text-[13px] text-red-700">
                      {exportMessage}
                    </p>
                  )}
                  {exportStep === 'sent' && !exportMessage && (
                    <p role="status" className="mt-2 font-ui text-[13px] text-gburg-gray">Sent!</p>
                  )}
                  <div className="mt-3 flex gap-2.5">
                    <button
                      type="button"
                      onClick={handleSendExport}
                      disabled={!exportTrimmed || exportUsernameInvalid || exportStep === 'sending'}
                      className={cn(
                        'rounded-full px-5 py-2.5 font-ui text-[15px] font-medium text-white transition-colors',
                        exportTrimmed && !exportUsernameInvalid && exportStep !== 'sending'
                          ? 'bg-gburg-blue hover:bg-[#0a3f87]'
                          : 'cursor-not-allowed bg-gburg-blue/40',
                      )}
                    >
                      {exportStep === 'sending' ? 'Sending…' : 'Send'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportOpen(false)}
                      className="rounded-full px-5 py-2.5 font-ui text-[15px] font-medium text-gburg-blue hover:bg-gburg-sand"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {error && (
          <p role="alert" className="mt-2 font-ui text-[14px] text-red-700">
            {error}
          </p>
        )}
        {saving && !error && (
          <p role="status" className="mt-2 font-ui text-[13px] text-gburg-gray">Saving…</p>
        )}
      </div>
    </>
  );

  return (
    <AnimatePresence>
      {open && layout === 'side' && (
        <motion.aside
          key="profile-panel-side"
          role="dialog"
          aria-modal="false"
          aria-labelledby="profile-panel-title"
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ duration: 0.3, ease: EASE }}
          className="profile-panel profile-panel-side"
        >
          {content}
        </motion.aside>
      )}
      {open && layout === 'sheet' && (
        <motion.div
          key="profile-panel-scrim"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="profile-panel-scrim"
        />
      )}
      {open && layout === 'sheet' && (
        <motion.div
          key="profile-panel-sheet"
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-panel-title"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ duration: 0.32, ease: EASE }}
          className="profile-panel profile-panel-sheet"
        >
          {content}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
