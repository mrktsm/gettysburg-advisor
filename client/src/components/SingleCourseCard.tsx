import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

/** Standalone course lookup using the same card as the recommendation list. */
export function SingleCourseCard({ course, onAsk }: { course: CourseCardData; onAsk: (text: string) => void }) {
  const { openId, plan, open, setCourseSlot } = useCoursePanel();
  return (
    <section aria-label="Course" className="course-list mt-6">
      <ul>
        <CourseCard
          course={course}
          slot={plan.find((entry) => entry.course.id === course.id)?.slot ?? null}
          open={course.id === openId}
          onAsk={onAsk}
          onToggleOpen={(anchor) => open(course, [course], anchor)}
          onSetSlot={(slot) => setCourseSlot(course, slot)}
        />
      </ul>
    </section>
  );
}
