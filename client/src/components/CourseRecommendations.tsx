import { Loader2, Sparkles } from 'lucide-react';
import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

/**
 * The recommendation list: every card fetched so far (the first batch, plus any appended by
 * "Suggest more courses"), in one bounded, internally-scrollable container (FR-45) — never
 * paginated behind a reveal step, since scrolling already handles a long list. "Suggest more
 * courses" is the list's only expansion control (FR-47): it fetches a new batch the same way as
 * today (a follow-up advisor request) and appends it here rather than opening a separate block.
 */
type CourseRecommendationsProps = {
  courses: CourseCardData[];
  onAsk: (text: string, options?: { silent?: boolean; moreCourses?: boolean }) => void;
  /** True while a "Suggest more courses" request is in flight — shows a spinner as the
   * scrollable list's own last row instead of the chat's usual thinking indicator, which
   * `ConversationTurn` suppresses for this one request (the loading feedback belongs inside
   * this scrollable container, not below it). */
  loading?: boolean;
};

export function CourseRecommendations({ courses, onAsk, loading = false }: CourseRecommendationsProps) {
  const { openId, saved, open, toggleSave } = useCoursePanel();
  const term = courses[0]?.term;

  return (
    <section aria-label="Recommended courses" className="course-list mt-6">
      <h2 className="course-list-title">Recommended{term && ` for ${term}`}</h2>
      <ul className="course-list-scroll">
        {courses.map((course) => (
          <CourseCard
            key={course.id}
            course={course}
            saved={saved.includes(course.id)}
            open={course.id === openId}
            onAsk={onAsk}
            onToggleOpen={(anchor) => open(course, courses, anchor)}
            onToggleSave={() => toggleSave(course)}
          />
        ))}
        {loading && (
          <li className="course-list-loading" aria-live="polite">
            <Loader2 aria-hidden="true" className="animate-spin" />
            Finding more courses…
          </li>
        )}
      </ul>
      <button
        type="button"
        onClick={() => onAsk(`Can you suggest more courses${term ? ` for ${term}` : ''}?`, { silent: true, moreCourses: true })}
        className="course-list-more"
        disabled={loading}
      >
        Suggest more courses
        <Sparkles aria-hidden="true" />
      </button>
    </section>
  );
}
