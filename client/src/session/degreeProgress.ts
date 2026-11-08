import { apiFetch } from '../lib/apiFetch';

/** One requirement_lines row's evaluated status, as
 * `compute_program_progress` (Story 3.1) returns it. `term` is always
 * `null` in this story -- `profile_courses` has no term column yet for a
 * course marked `current` (an accepted v1 limitation) -- render around the
 * gap, never a placeholder implying a term exists. */
export type RequirementLineStatus = 'met' | 'in_progress' | 'not_met';

/** `'courses'` = core: a small, explicit, named list -- expand to every
 * one of them via `all_courses`. `'attribute'`/`'subject'`/`'subject_range'`
 * = elective: a pool, potentially large -- `all_courses` is always `null`
 * for these; the client renders a compact count bar instead (spec-4-7). */
export type ResolutionKind = 'courses' | 'attribute' | 'subject' | 'subject_range';

export type AllCoursesEntry = {
  code: string;
  status: 'completed' | 'in_progress' | 'not_taken';
};

export type RequirementLine = {
  requirement_line_id: string;
  requirement_name: string;
  status: RequirementLineStatus;
  satisfying_courses: string[];
  min_count: number;
  term: string | null;
  resolution_kind: ResolutionKind;
  /** Populated only when `resolution_kind === 'courses'` -- every named
   * course with its own completed/in-progress/not-taken status, uncapped
   * by `min_count`, in the authored (DB row JSON array) order. `null` for
   * every other `resolution_kind` -- the client never attempts to render a
   * course-by-course list for those (the eligible pool is never fully
   * materialized for `attribute`/`subject`/`subject_range`). */
  all_courses: AllCoursesEntry[] | null;
};

/** One resolved program's progress -- the per-program shape the client
 * builds every panel's content from (spec-4-7). The curriculum panel's
 * single program is wrapped into a one-element array of these purely
 * client-side (see `fetchDegreeProgress` below); the major/minor panels'
 * `"programs"` arrays map directly onto this shape. */
export type ProgramProgress = {
  program: string;
  programStatus: 'declared' | 'intended';
  /** `false` for a declared/intended selection with no authored
   * `requirement_seeds.json` checklist yet (FR-8a) -- `lines` is `[]` in
   * that case, and the panel renders the "please clarify" message on this
   * selection's own tab rather than hiding the tab. */
  available: boolean;
  programId: string | null;
  title: string;
  lines: RequirementLine[];
};

type DegreeProgressEnvelope =
  | { status: 'ok'; lines: RequirementLine[] }
  | { status: 'no_profile'; lines: RequirementLine[] }
  | { status: 'error'; reason: string };

type DeclaredProgressEnvelope =
  | {
      status: 'ok';
      programs: {
        program: string;
        program_status: 'declared' | 'intended';
        available: boolean;
        program_id: string | null;
        title: string;
        lines: RequirementLine[];
      }[];
    }
  | { status: 'no_profile'; lines: RequirementLine[] }
  | { status: 'not_applicable'; programs: [] }
  | { status: 'error'; reason: string };

/** The shared fetch-result contract `DegreeProgressPanel` renders against
 * (spec-4-4, restructured by spec-4-7 into a `programs` list so a
 * multi-major/minor profile can show one tab per selection). Every variant
 * the panel might need to branch on:
 *
 *   - `'ok'` -- a non-empty list of resolved programs to render (one tab
 *     each when there's more than one).
 *   - `'not_applicable'` -- no major/minor declared/intended at all
 *     (undecided). The curriculum panel's own fetch never produces this.
 *   - `'failed'` -- a request failure or the defensive `no_profile` race,
 *     both shown with today's one error message -- unchanged behavior.
 */
export type ProgressFetchResult =
  | { status: 'ok'; programs: ProgramProgress[] }
  | { status: 'not_applicable' }
  | { status: 'failed' };

/** The evaluated requirement-line progress for one program against this
 * session's saved profile (`GET /degree-progress/{programId}`), mirroring
 * `fetchProfile`'s own shape: never throws. Only ever produces `'ok'`/
 * `'failed'` -- the curriculum panel's own program_id is always either
 * resolved or empty, never `not_applicable` (a major/minor-progress-only
 * outcome).
 *
 * The Gettysburg Curriculum route/envelope is completely unchanged
 * server-side (spec-4-7) -- this function wraps its `{status, lines}` body
 * into the shared one-element `programs` array purely client-side. */
export async function fetchDegreeProgress(programId: string): Promise<ProgressFetchResult> {
  const response = await apiFetch(`/degree-progress/${programId}`);
  if (!response.ok) return { status: 'failed' };
  const body: DegreeProgressEnvelope = await response.json();
  if (body.status !== 'ok') return { status: 'failed' };
  return {
    status: 'ok',
    programs: [
      {
        program: 'Gettysburg Curriculum',
        programStatus: 'declared',
        available: true,
        programId: 'curriculum',
        title: 'Gettysburg Curriculum',
        lines: body.lines,
      },
    ],
  };
}

/** Shared by `fetchMajorProgress`/`fetchMinorProgress` (spec-4-4, spec-4-5,
 * spec-4-7) -- identical in every way except which route they call. Maps
 * the `/major`/`/minor` envelope's `"programs"` array through directly
 * (snake_case -> camelCase field renames only). */
async function fetchDeclaredProgress(path: string): Promise<ProgressFetchResult> {
  const response = await apiFetch(path);
  if (!response.ok) return { status: 'failed' };
  const body: DeclaredProgressEnvelope = await response.json();
  if (body.status === 'ok') {
    return {
      status: 'ok',
      programs: body.programs.map((entry) => ({
        program: entry.program,
        programStatus: entry.program_status,
        available: entry.available,
        programId: entry.program_id,
        title: entry.title,
        lines: entry.lines,
      })),
    };
  }
  if (body.status === 'not_applicable') return { status: 'not_applicable' };
  return { status: 'failed' };
}

/** The evaluated requirement-line progress for every one of the session's
 * own declared/intended majors (`GET /degree-progress/major`, spec-4-4,
 * spec-4-7) -- can produce all three `ProgressFetchResult` variants. */
export function fetchMajorProgress(): Promise<ProgressFetchResult> {
  return fetchDeclaredProgress('/degree-progress/major');
}

/** The evaluated requirement-line progress for every one of the session's
 * own declared/intended minors (`GET /degree-progress/minor`, spec-4-5,
 * spec-4-7) -- same mechanism as `fetchMajorProgress`, mirrored. */
export function fetchMinorProgress(): Promise<ProgressFetchResult> {
  return fetchDeclaredProgress('/degree-progress/minor');
}
