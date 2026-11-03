import { apiFetch } from '../lib/apiFetch';

/** Declared means already on the student's record; intended is the default
 * for a first-year/sophomore who hasn't formally declared yet. */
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
  class_year: string;
  captured_at: string;
  interests: string[];
  majors: ProgramSelection[];
  minors: ProgramSelection[];
  courses: CourseSelection[];
  /** Present only when an export email was requested on this save — absent
   * for every other save, including a resumed-from-refresh read. */
  emailStatus?: 'sent' | 'failed';
  emailMessage?: string;
};

export type Catalogs = {
  interests: string[];
  majors: string[];
  minors: string[];
  courses: CatalogCourse[];
};

/** The five fields `IntakeBoard` pre-fills from — a subset of `Profile`,
 * shared by both a freshly-fetched profile and a client-side-parsed
 * emailed-export file (spec-1-7). Never includes email: that's never part
 * of the export, so it's always typed fresh after an upload. */
export type ProfileSeed = Pick<Profile, 'class_year' | 'interests' | 'majors' | 'minors' | 'courses'>;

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

  const { class_year, interests, majors, minors, courses } = record;

  if (typeof class_year !== 'string' || class_year.trim() === '') {
    fail("That file isn't valid — it's missing a class year.");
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
    class_year: class_year as string,
    interests: interests as string[],
    majors: majors as ProgramSelection[],
    minors: minors as ProgramSelection[],
    courses: courses as CourseSelection[],
  };
}

type ProfileEnvelope =
  | { status: 'ok'; profile: Profile | null; email_status?: 'sent' | 'failed'; email_message?: string }
  | { status: 'error'; message: string };

export type IntakeSubmission = {
  classYear: string;
  interests: string[];
  majors: ProgramSelection[];
  minors: ProgramSelection[];
  courses: CourseSelection[];
  /** Required on `IntakeBoard` itself (enforced client-side there, alongside
   * class year, before Continue is enabled) but still optional on this type
   * and the server — `ProfilePanel.tsx`'s autosave never collects an email
   * and must keep working unchanged; omitted from the POST body entirely
   * when blank/whitespace. */
  email?: string;
};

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
 * any validation error or request failure. */
export async function submitProfile(submission: IntakeSubmission): Promise<Profile> {
  const email = submission.email?.trim();
  const response = await apiFetch('/intake/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      class_year: submission.classYear,
      interests: submission.interests,
      majors: submission.majors,
      minors: submission.minors,
      courses: submission.courses,
      ...(email ? { email } : {}),
    }),
  });
  const body: ProfileEnvelope = await response.json();
  if (!response.ok || body.status !== 'ok') {
    throw new Error(body.status === 'error' ? body.message : 'Could not save your answers.');
  }
  const profile = body.profile as Profile;
  return body.email_status
    ? { ...profile, emailStatus: body.email_status, emailMessage: body.email_message }
    : profile;
}
