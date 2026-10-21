import type { CourseCardData } from '../types/course';

type Section = CourseCardData['sections'][number];

/** A section's seats as a short label, and how worried to look about it. */
export function availability(section: Section) {
  if (section.seats === 0) return { label: 'Full', tone: 'full' } as const;
  if (section.seats / section.capacity <= 0.15) return { label: `${section.seats} left`, tone: 'low' } as const;
  return { label: `${section.seats} open`, tone: 'open' } as const;
}
