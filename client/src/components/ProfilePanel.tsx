import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { ClassYearField, CoursesField, InterestsField, MajorsMinorsField } from './ProfileFields';
import { apiFetch } from '../lib/apiFetch';
import { fetchCatalogs, submitProfile } from '../session/intake';
import type { Catalogs, CourseSelection, Profile, ProgramSelection } from '../session/intake';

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

type ProfilePayload = {
  classYear: string | null;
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
export function ProfilePanel({ open, onClose, onProfileSaved }: ProfilePanelProps) {
  const layout: 'side' | 'sheet' = useMediaQuery(WIDE_QUERY) ? 'side' : 'sheet';

  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [classYear, setClassYear] = useState<string | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [majors, setMajors] = useState<ProgramSelection[]>([]);
  const [minors, setMinors] = useState<ProgramSelection[]>([]);
  const [courses, setCourses] = useState<CourseSelection[]>([]);
  const [department, setDepartment] = useState('');
  // False until the open-fetch (catalogs + current profile) resolves — the
  // autosave effect below must never fire on that initial hydration.
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
  // False whenever the panel is closed (or has just been told to close by a
  // session reset elsewhere) — a save already in flight at that moment must
  // not apply its result once it resolves, since it's answering for a
  // profile view that's no longer current.
  const aliveRef = useRef(false);

  useEffect(() => {
    if (!open) {
      aliveRef.current = false;
      setLoaded(false);
      // Reset every field back to default so a quick reopen can never show
      // (and let a student interact with) the previous session's stale
      // data while the fresh fetch is still in flight — the loading gate
      // below is keyed on `catalogs === null`, which must be true again.
      setCatalogs(null);
      setClassYear(null);
      setInterests([]);
      setMajors([]);
      setMinors([]);
      setCourses([]);
      setDepartment('');
      return;
    }
    aliveRef.current = true;
    let cancelled = false;
    setError(null);
    Promise.all([fetchCatalogs(), loadProfileOrThrow()])
      .then(([loadedCatalogs, profile]) => {
        if (cancelled) return;
        setCatalogs(loadedCatalogs);
        setClassYear(profile?.class_year ?? null);
        setInterests(profile?.interests ?? []);
        setMajors(profile?.majors ?? []);
        setMinors(profile?.minors ?? []);
        setCourses(profile?.courses ?? []);
        setDepartment('');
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
    // Class year is the one field the server requires. `IntakeBoard` enforces
    // the same requirement with a disabled Continue button; here, autosave
    // just waits for it instead of sending a request already known to fail.
    if (!payload || !payload.classYear) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await submitProfile({
        classYear: payload.classYear,
        interests: payload.interests,
        majors: payload.majors,
        minors: payload.minors,
        courses: payload.courses,
      });
      // Superseded: the panel closed (or a session reset closed it)
      // while this request was in flight — its result no longer applies.
      if (!aliveRef.current) return;
      setError(null);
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
    payloadRef.current = { classYear, interests, majors, minors, courses };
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
  }, [loaded, classYear, interests, majors, minors, courses]);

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

  const unsavedWithoutClassYear =
    classYear === null && (interests.length > 0 || majors.length > 0 || minors.length > 0 || courses.length > 0);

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
            <ClassYearField classYear={classYear} onSelect={setClassYear} />
            {unsavedWithoutClassYear && (
              <p role="status" className="mb-9 font-ui text-[13px] text-gburg-orange">
                Pick a class year to save your changes.
              </p>
            )}
            <MajorsMinorsField catalogs={catalogs} majors={majors} setMajors={setMajors} minors={minors} setMinors={setMinors} />
            <InterestsField catalogs={catalogs} interests={interests} setInterests={setInterests} />
            <CoursesField catalogs={catalogs} courses={courses} setCourses={setCourses} department={department} setDepartment={setDepartment} />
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
