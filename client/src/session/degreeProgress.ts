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
  | { status: 'ok'; lines: RequirementLine[] }
  | { status: 'no_profile'; lines: RequirementLine[] }
  | { status: 'error'; reason: string };

/** `success` is `true` only for a real `status: "ok"` response -- `false`
 * covers the defensive `no_profile` race and any request failure alike, so
 * `DegreeProgressPanel` has one flag to hand `onFirstLoadResolved`. */
export type DegreeProgressResult =
  | { success: true; lines: RequirementLine[] }
  | { success: false };

/** The evaluated requirement-line progress for one program against this
 * session's saved profile (`GET /degree-progress/{programId}`), mirroring
 * `fetchProfile`'s own shape: never throws. */
export async function fetchDegreeProgress(programId: string): Promise<DegreeProgressResult> {
  const response = await apiFetch(`/degree-progress/${programId}`);
  if (!response.ok) return { success: false };
  const body: DegreeProgressEnvelope = await response.json();
  if (body.status !== 'ok') return { success: false };
  return { success: true, lines: body.lines };
}
