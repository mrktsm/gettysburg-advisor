/**
 * Class-year constants shared across the Intake Board, My Profile panel, and
 * `isProfileComplete` (session/intake.ts) — kept in their own file, not a
 * component file, so the three of them stay react-refresh-safe (a component
 * file may only export components).
 */

/** Not yet enrolled — hasn't started classes, so there's nothing to mark
 * "completed"/"current" and no major/minor is actually declared yet, only
 * intended (see `CoursesField`/`MajorsMinorsField` in ProfileFields.tsx,
 * which both key off this exact label). */
export const INCOMING_STUDENT_CLASS_YEAR = 'Incoming Student';

export const CLASS_YEARS = [INCOMING_STUDENT_CLASS_YEAR, 'First-year', 'Sophomore', 'Junior', 'Senior'];

/** Sophomore and up have had time to actually take classes, so a profile (or
 * an intake submission) that still lists none of them isn't a believable
 * advising starting point the way it is for a First-year a few weeks in —
 * Junior/Senior especially, where having zero completed/current courses on
 * file would be an obvious gap. Shared by `isProfileComplete` and
 * `IntakeBoard`'s own Continue gate, so the rule can't drift between the two. */
export const CLASS_YEARS_REQUIRING_COURSES = ['Sophomore', 'Junior', 'Senior'];
