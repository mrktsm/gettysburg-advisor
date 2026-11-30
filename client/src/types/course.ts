/** Presentation data for an in-chat course card, independent of the API transport. */
export type CourseCardData = {
  id: string;
  code: string;
  title: string;
  term: string;
  credits: number;
  category: string;
  summary: string;
  /** Why the advisor suggests this course for this student; falls back to the summary. */
  reason?: string;
  description: string;
  prerequisites: string;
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
