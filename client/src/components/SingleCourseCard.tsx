import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

/**
 * Exactly one course, shown as its own standalone card (FR-46) — when the student asks about,
 * or expresses interest in, one specific named course. Reuses the same `CourseCard` the
 * recommendation list (`CourseRecommendations`) does, but without any of that list's own
 * chrome: no "Recommended for {term}" heading, and no "Suggest more courses" control (FR-47) —
 * that control belongs to an actual multi-course batch, never a single direct lookup.
 */
export function SingleCourseCard({ course, onAsk }: { course: CourseCardData; onAsk: (text: string) => void }) {
  const { openId, saved, open, toggleSave } = useCoursePanel();
  return (
    <section aria-label="Course" className="course-list mt-6">
      <ul className="course-list-scroll">
        <CourseCard
          course={course}
          saved={saved.includes(course.id)}
          open={course.id === openId}
          onAsk={onAsk}
          onToggleOpen={(anchor) => open(course, [course], anchor)}
          onToggleSave={() => toggleSave(course)}
        />
      </ul>
    </section>
  );
}
