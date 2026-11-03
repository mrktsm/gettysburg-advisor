import { apiFetch } from '../lib/apiFetch';

/** One requirement_lines row's evaluated status, as
 * `compute_program_progress` (Story 3.1) returns it. `term` is always
 * `null` in this story -- `profile_courses` has no term column yet for a
 * course marked `current` (an accepted v1 limitation) -- render around the
 * gap, never a placeholder implying a term exists. */
export type RequirementLineStatus = 'met' | 'in_progress' | 'not_met';

export type RequirementLine = {
  requirement_line_id: string;
  requirement_name: string;
  status: RequirementLineStatus;
  satisfying_courses: string[];
  min_count: number;
  term: string | null;
};

type DegreeProgressEnvelope =
  | { status: 'ok'; program_id?: string; title?: string; lines: RequirementLine[] }
  | { status: 'no_profile'; lines: RequirementLine[] }
  | { status: 'not_applicable'; lines: RequirementLine[] }
  | { status: 'unavailable'; lines: RequirementLine[] }
  | { status: 'error'; reason: string };

/** The shared fetch-result contract `DegreeProgressPanel` renders against
 * (spec-4-4) -- generalized from the old `DegreeProgressResult`'s binary
 * success/failure so the panel can also carry the two "declared but
 * nothing to show" terminal states FR-8a needs, without a `DegreeProgressPanel`
 * rendering `undefined` lines.
 *
 *   - `'ok'` -- a real line list to render, plus an optional resolved
 *     `title` (the major-progress panel's resolved catalog name; the
 *     curriculum panel's call never needs it).
 *   - `'not_applicable'` -- no major declared/intended at all (undecided).
 *   - `'unavailable'` -- a major was chosen but has no authored checklist
 *     yet.
 *   - `'failed'` -- a request failure or the defensive `no_profile` race,
 *     both shown with today's one error message -- unchanged behavior for
 *     the curriculum panel, which only ever produces `'ok'`/`'failed'`.
 */
export type ProgressFetchResult =
  | { status: 'ok'; lines: RequirementLine[]; title?: string }
  | { status: 'not_applicable' }
  | { status: 'unavailable' }
  | { status: 'failed' };

/** The evaluated requirement-line progress for one program against this
 * session's saved profile (`GET /degree-progress/{programId}`), mirroring
 * `fetchProfile`'s own shape: never throws. Only ever produces `'ok'`/
 * `'failed'` -- the curriculum panel's own program_id is always either
 * resolved or empty, never `not_applicable`/`unavailable` (those are
 * major/minor-progress-only outcomes). */
export async function fetchDegreeProgress(programId: string): Promise<ProgressFetchResult> {
  const response = await apiFetch(`/degree-progress/${programId}`);
  if (!response.ok) return { status: 'failed' };
  const body: DegreeProgressEnvelope = await response.json();
  if (body.status !== 'ok') return { status: 'failed' };
  return { status: 'ok', lines: body.lines };
}

/** Shared by `fetchMajorProgress`/`fetchMinorProgress` (spec-4-4, spec-4-5)
 * -- identical in every way except which route they call. */
async function fetchDeclaredProgress(path: string): Promise<ProgressFetchResult> {
  const response = await apiFetch(path);
  if (!response.ok) return { status: 'failed' };
  const body: DegreeProgressEnvelope = await response.json();
  if (body.status === 'ok') return { status: 'ok', lines: body.lines, title: body.title };
  if (body.status === 'not_applicable') return { status: 'not_applicable' };
  if (body.status === 'unavailable') return { status: 'unavailable' };
  return { status: 'failed' };
}

/** The evaluated requirement-line progress for the session's own
 * declared/intended major (`GET /degree-progress/major`, spec-4-4) --
 * can produce all four `ProgressFetchResult` variants. */
export function fetchMajorProgress(): Promise<ProgressFetchResult> {
  return fetchDeclaredProgress('/degree-progress/major');
}

/** The evaluated requirement-line progress for the session's own
 * declared/intended minor (`GET /degree-progress/minor`, spec-4-5) -- same
 * mechanism as `fetchMajorProgress`, mirrored. */
export function fetchMinorProgress(): Promise<ProgressFetchResult> {
  return fetchDeclaredProgress('/degree-progress/minor');
}
