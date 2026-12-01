import { Sparkles } from 'lucide-react';
import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

/**
 * The recommendation list: every card fetched so far (the first batch, plus any appended by
 * "Suggest more courses"), in one bounded, internally-scrollable container (FR-45) — never
 * paginated behind a reveal step, since scrolling already handles a long list. "Suggest more
 * courses" is the list's only expansion control (FR-47): it sends an ordinary, visible
 * follow-up question — a new turn, the chat's usual thinking indicator, and the growing list
 * rendering below that new message, same as any other ask — and appends the new batch here
 * rather than opening a separate block. Hidden for a single-course case — that reads as a direct
 * lookup, not a batch with more to offer, the same reason `SingleCourseCard` never shows it.
 */
type CourseRecommendationsProps = {
  courses: CourseCardData[];
  onAsk: (text: string, options?: { silent?: boolean }) => void;
};

export function CourseRecommendations({ courses, onAsk }: CourseRecommendationsProps) {
  const { openId, plan, open, setCourseSlot } = useCoursePanel();
  const term = courses[0]?.term;

  return (
    <section aria-label="Recommended courses" className="course-list mt-6">
      <h2 className="course-list-title">Recommended{term && ` for ${term}`}</h2>
      <ul className="course-list-scroll scroll-fade">
        {courses.map((course) => (
          <CourseCard
            key={course.id}
            course={course}
            slot={plan.find((entry) => entry.course.id === course.id)?.slot ?? null}
            open={course.id === openId}
            onAsk={onAsk}
            onToggleOpen={(anchor) => open(course, courses, anchor)}
            onSetSlot={(slot) => setCourseSlot(course, slot)}
          />
        ))}
      </ul>
      {courses.length > 1 && (
        <button
          type="button"
          onClick={() => onAsk(`Can you suggest more courses${term ? ` for ${term}` : ''}?`)}
          className="course-list-more"
        >
          Suggest more courses
          <Sparkles aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
