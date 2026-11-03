/** The advising summary the backend returns from `POST /summary`. */
export type CourseStatus = 'planning' | 'considering' | 'ruled_out' | 'completed' | 'mentioned';

export type Summary = {
  generated_at: string;
  /** The model's short account of what the student wanted. */
  overview: string;
  /** What the student said about themselves; nothing here is verified. */
  student_reported: {
    majors: string[];
    minors: string[];
    completed_courses: string[];
    interests: string[];
    notes: string[];
  };
  /** Completed courses the student listed that are not catalog codes, for the advisor to check. */
  completed_not_matched: string[];
  /** Titles, prerequisites, and offered status come from the catalog, not the model. */
  courses: {
    code: string;
    title: string;
    term: string | null;
    offered_that_term: boolean | null;
    prerequisites: string;
    status: CourseStatus;
    why: string;
  }[];
  courses_not_in_catalog: string[];
  /** Everything that is not a single course, as the model wrote it from the chat. */
  topics: { title: string; summary: string; source: 'student' | 'assistant' | 'both' }[];
  open_questions: string[];
  notes: string[];
};
