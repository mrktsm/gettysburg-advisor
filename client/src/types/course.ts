/** A course a student attached to a message, so the advisor knows what "it" means. */
export type CourseRef = { code: string; title: string; term: string };

/** What a course counts toward for this student, as judged by the advisor. */
export type CourseTag = 'Major' | 'Minor' | 'Gen ed' | 'Elective';

/**
 * One course in the course list, as sent by the server's show_courses tool.
 * Everything here comes from the course database except `reason` and `tag`,
 * which are the advisor's judgment for this student.
 */
export type CourseCardData = {
  id: string;
  code: string;
  title: string;
  term: string;
  credits: number;
  tag?: CourseTag;
  /** Gettysburg Curriculum areas the catalog lists for the course. */
  curriculum?: string[];
  summary: string;
  /** Why the advisor suggests this course for this student; falls back to the summary. */
  reason?: string;
  /** Whether the student currently qualifies for this course — the advisor's own judgment,
   * same as `tag`/`reason`, not a client-side computation. Gates the add-to-plan control. */
  eligible: boolean;
  /** Set only when `eligible` is false: the specific missing prerequisite(s), shown in place
   * of an active add control. */
  ineligible_reason?: string;
  description: string;
  prerequisites: string;
  /** Enforced limits that aren't prerequisites, such as a credit exclusion. */
  restrictions?: string;
  sections: {
    name: string;
    instructor: string;
    schedule: string;
    location: string;
    seats: number;
    capacity: number;
    notes?: string;
  }[];
};
