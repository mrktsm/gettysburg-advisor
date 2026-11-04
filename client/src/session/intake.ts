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
};

export type Catalogs = {
  interests: string[];
  majors: string[];
  minors: string[];
  courses: CatalogCourse[];
};

type ProfileEnvelope = { status: 'ok'; profile: Profile | null } | { status: 'error'; message: string };

export type IntakeSubmission = {
  classYear: string;
  interests: string[];
  majors: ProgramSelection[];
  minors: ProgramSelection[];
  courses: CourseSelection[];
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
  const response = await apiFetch('/intake/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      class_year: submission.classYear,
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
