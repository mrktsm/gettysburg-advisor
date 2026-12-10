import { apiFetch } from '../lib/apiFetch';
import { CLASS_YEARS_REQUIRING_COURSES, INCOMING_STUDENT_CLASS_YEAR } from './classYears';

/** Remembers the Gettysburg email username across every place that asks
 * for it — the intake board and "My Profile"'s export button both read and
 * write this same key — so typing it once (anywhere) means never retyping
 * it again this browser tab. `sessionStorage` only: never sent anywhere,
 * never server-side, and cleared with the anonymous session. Browser session restore
 * may retain tab storage after a tab is closed. Wrapped in
 * try/catch: a private-browsing/storage-disabled edge case degrades to
 * "just type it," never a crash. */
const EMAIL_USERNAME_STORAGE_KEY = 'gettysburg-email-username';

export function getRememberedEmailUsername(): string {
  try {
    return sessionStorage.getItem(EMAIL_USERNAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function rememberEmailUsername(value: string) {
  try {
    sessionStorage.setItem(EMAIL_USERNAME_STORAGE_KEY, value);
  } catch {
    // Best-effort convenience only.
  }
}

/** Declared means already on the student's record; intended means the
 * student has it in mind but hasn't formally declared yet. A newly-added
 * pick defaults to declared; the per-pill dropdown toggles it to intended. */
export type ProgramStatus = 'declared' | 'intended';

export type ProgramSelection = { program: string; status: ProgramStatus };

/** Completed means already taken; current means in progress this term. */
export type CourseStatus = 'completed' | 'current';

/** A selected course, keyed by `(course_id, code)` — `code` alone isn't
 * unique (e.g. MATH 112 regular vs. Honors are different `course_id`s
 * sharing a code), so both travel together end to end. */
export type CourseSelection = { course_id: string; code: string; status: CourseStatus };

/** One catalog listing entry, as the client receives the full non-
 * administrative catalog from `GET /intake/catalogs`. */
export type CatalogCourse = { course_id: string; code: string; title: string; subject: string };

export type Profile = {
  profile_id: number;
  /** Optional, free-typed, collected once at intake only — never editable
   * via the My Profile panel; used to customize the "My Profile" trigger
   * pill to "{name}'s Profile" when set. */
  name: string | null;
  class_year: string | null;
  captured_at: string;
  interests: string[];
  majors: ProgramSelection[];
  minors: ProgramSelection[];
  courses: CourseSelection[];
};

export type Catalogs = {
  interests: string[];
  majors: string[];
  minors: string[];
  courses: CatalogCourse[];
};

/** The fields `IntakeBoard` pre-fills from — the five `Profile` fields,
 * shared by both a freshly-fetched profile and a client-side-parsed
 * emailed-export file (spec-1-7), plus the optional `email` the export file
 * now also carries (the address it was sent to) — present only on an
 * uploaded file, never on a freshly-fetched `Profile` (email is never
 * persisted server-side), used only to pre-fill `IntakeBoard`'s email field
 * on resume so the student doesn't have to retype it. */
export type ProfileSeed = Pick<Profile, 'class_year' | 'interests' | 'majors' | 'minors' | 'courses'> & {
  email?: string;
  name?: string | null;
};

function fail(message: string): never {
  throw new Error(message);
}

function isProgramStatus(value: unknown): value is ProgramStatus {
  return value === 'declared' || value === 'intended';
}

function isCourseStatus(value: unknown): value is CourseStatus {
  return value === 'completed' || value === 'current';
}

function isProgramSelection(value: unknown): value is ProgramSelection {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).program === 'string' &&
    isProgramStatus((value as Record<string, unknown>).status)
  );
}

function isCourseSelection(value: unknown): value is CourseSelection {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).course_id === 'string' &&
    typeof (value as Record<string, unknown>).code === 'string' &&
    isCourseStatus((value as Record<string, unknown>).status)
  );
}

/** Parses the JSON `text` of a file the student picked on the Welcome
 * screen — the same shape Story 1.6 emails out — into a `ProfileSeed`.
 * Entirely client-side (AD-18): no network request. Shape-checking only,
 * not a re-implementation of server-side validation (see Design Notes in
 * spec-1-7) — throws a plain `Error` with a readable message on the first
 * thing that's wrong, and never partially returns a malformed object. */
export function parseIntakeExport(text: string): ProfileSeed {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail("That file isn't valid — it doesn't look like an exported intake file.");
  }

  if (typeof parsed !== 'object' || parsed === null) {
    fail("That file isn't valid — it doesn't look like an exported intake file.");
  }
  const record = parsed as Record<string, unknown>;

  const { class_year, interests, majors, minors, courses, email, name } = record;

  // Optional, like every other field — present only to type-check it when the
  // file does carry one; absent or blank is a perfectly valid export.
  if (class_year !== undefined && class_year !== null && typeof class_year !== 'string') {
    fail("That file isn't valid — its class year isn't formatted as expected.");
  }
  if (!Array.isArray(interests) || !interests.every((item) => typeof item === 'string')) {
    fail("That file isn't valid — its interests aren't formatted as expected.");
  }
  if (!Array.isArray(majors) || !majors.every(isProgramSelection)) {
    fail("That file isn't valid — its majors aren't formatted as expected.");
  }
  if (!Array.isArray(minors) || !minors.every(isProgramSelection)) {
    fail("That file isn't valid — its minors aren't formatted as expected.");
  }
  if (!Array.isArray(courses) || !courses.every(isCourseSelection)) {
    fail("That file isn't valid — its courses aren't formatted as expected.");
  }

  return {
    class_year: (typeof class_year === 'string' && class_year.trim()) || null,
    interests: interests as string[],
    majors: majors as ProgramSelection[],
    minors: minors as ProgramSelection[],
    courses: courses as CourseSelection[],
    // Lenient: an older export predating either field simply omits it, and
    // that's fine — both are pre-fill convenience, not a required part of
    // the shape.
    ...(typeof email === 'string' && email.trim() ? { email: email.trim() } : {}),
    ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}),
  };
}

type ProfileEnvelope =
  | { status: 'ok'; profile: Profile | null }
  | { status: 'error'; message: string };

export type IntakeSubmission = {
  classYear: string | null;
  /** Optional, only ever meaningfully set by `IntakeBoard`'s own Name
   * field; `ProfilePanel`'s later saves forward whatever the already-
   * loaded profile's `name` was, never exposing it as editable there. */
  name?: string | null;
  interests: string[];
  majors: ProgramSelection[];
  minors: ProgramSelection[];
  courses: CourseSelection[];
};

/** The result of an explicit "email me a copy" action (`sendIntakeExportEmail`)
 * — a send failure is a normal, expected outcome, never thrown, so the
 * caller can show it inline next to whatever triggered the send. */
export type ExportEmailResult = { status: 'sent' | 'failed'; message?: string };

/** The catalog-search option lists (interests/majors/minors read from JSON,
 * courses read from the course catalog database), server-side. */
export async function fetchCatalogs(): Promise<Catalogs> {
  const response = await apiFetch('/intake/catalogs');
  if (!response.ok) throw new Error('Could not load the catalog.');
  return response.json();
}

/** The saved profile for this session, or null if intake hasn't been
 * completed yet. Never throws for "no profile" — only for a request that
 * failed outright. */
export async function fetchProfile(): Promise<Profile | null> {
  const response = await apiFetch('/intake/profile');
  if (!response.ok) return null;
  const body: ProfileEnvelope = await response.json();
  return body.status === 'ok' ? body.profile : null;
}

/** Saves one intake submission via `POST /intake/profile` (the single
 * `update_profile` mutation path, AD-4). Throws with a readable message on
 * any validation error or request failure. Never sends or triggers an
 * export email itself — that's always a separate, explicit action
 * (`sendIntakeExportEmail`), never a side effect of saving. */
export async function submitProfile(submission: IntakeSubmission): Promise<Profile> {
  const response = await apiFetch('/intake/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      class_year: submission.classYear,
      name: submission.name ?? null,
      interests: submission.interests,
      majors: submission.majors,
      minors: submission.minors,
      courses: submission.courses,
    }),
  });
  const body: ProfileEnvelope = await response.json();
  if (!response.ok || body.status !== 'ok') {
    throw new Error(body.status === 'error' ? body.message : 'Could not save your answers.');
  }
  return body.profile as Profile;
}

/** Emails the student's already-saved profile as a structured JSON export
 * to `email` (a `@gettysburg.edu` address) via `POST /intake/export-email`
 * — an explicit action, never automatic. Throws only on a validation error
 * (e.g. a non-`@gettysburg.edu` address, or no profile saved yet); an SMTP
 * delivery failure is a normal `{status: 'failed'}` result, not a throw. */
export async function sendIntakeExportEmail(email: string): Promise<ExportEmailResult> {
  const response = await apiFetch('/intake/export-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const body: { status: 'ok'; email_status: 'sent' | 'failed'; email_message?: string } | { status: 'error'; message: string } =
    await response.json();
  if (!response.ok || body.status !== 'ok') {
    throw new Error(body.status === 'error' ? body.message : 'Could not send the email.');
  }
  return { status: body.email_status, message: body.email_message };
}

/** Emails the plan-summary PDF the browser just built (the "Send to Email"
 * button beside "Download PDF" on the preview) to `email` — a
 * `@gettysburg.edu` address, independent of intake or any saved profile.
 * Sent as multipart form data, not JSON, since `pdf` is binary. `includeProfile`
 * is the student's own choice, from the preview's "also send my profile?"
 * prompt, to attach their saved profile too so they can resume from it
 * later — the server silently falls back to the PDF alone if there's no
 * session or saved profile to attach. Throws only on a validation error (a
 * non-`@gettysburg.edu` address); an SMTP delivery failure is a normal
 * `{status: 'failed'}` result, not a throw. */
export async function sendPlanPdfEmail(email: string, pdf: Blob, filename: string, includeProfile: boolean): Promise<ExportEmailResult> {
  const formData = new FormData();
  formData.append('email', email);
  formData.append('pdf', pdf, filename);
  formData.append('include_profile', includeProfile ? 'true' : 'false');
  const response = await apiFetch('/intake/send-plan-pdf', { method: 'POST', body: formData });
  const body: { status: 'ok'; email_status: 'sent' | 'failed'; email_message?: string } | { status: 'error'; message: string } =
    await response.json();
  if (!response.ok || body.status !== 'ok') {
    throw new Error(body.status === 'error' ? body.message : 'Could not send the email.');
  }
  return { status: body.email_status, message: body.email_message };
}

/** A saved profile only counts as complete enough to suggest from once it has a major
 * (declared or intended — either counts, since even an intended pick is a real signal
 * to build on) — an Incoming Student is the one exception, fully optional across the
 * board, since nothing is really "declared" before they've even started classes. A
 * profile that saved with everything left blank (every field is optional at intake)
 * otherwise reads as no profile at all: `App.tsx`'s `profileIncomplete`, and so the "My
 * Profile"/"complete your profile" prompting, key off this rather than merely
 * `profile !== null`. Sophomore/Junior/Senior additionally need at least one course
 * on file (`CLASS_YEARS_REQUIRING_COURSES`) — First-year and Incoming Student don't. */
export function isProfileComplete(profile: Profile | null): boolean {
  if (!profile) return false;
  if (profile.class_year === INCOMING_STUDENT_CLASS_YEAR) return true;
  if (profile.majors.length === 0) return false;
  if (profile.class_year && CLASS_YEARS_REQUIRING_COURSES.includes(profile.class_year)) {
    return profile.courses.length > 0;
  }
  return true;
}
