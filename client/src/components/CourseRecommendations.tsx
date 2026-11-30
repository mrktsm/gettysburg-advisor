import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

const PREVIEW_COUNT = 3;

type CourseRecommendationsProps = {
  courses: CourseCardData[];
  onAsk: (text: string, options?: { silent?: boolean }) => void;
};

export function CourseRecommendations({ courses, onAsk }: CourseRecommendationsProps) {
  const { openId, plan, open, setCourseSlot } = useCoursePanel();
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const term = courses[0]?.term;
  const hasMore = courses.length > PREVIEW_COUNT;
  const scrollable = hasMore && expanded;
  const visibleCourses = scrollable ? courses : courses.slice(0, PREVIEW_COUNT);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!scrollable || !list) return;
    const firstNewCourse = list.children.item(PREVIEW_COUNT);
    if (firstNewCourse instanceof HTMLElement) {
      const rowTop = firstNewCourse.offsetTop;
      const rowBottom = rowTop + firstNewCourse.offsetHeight;
      list.scrollTop = Math.min(rowTop, Math.max(0, rowBottom - list.clientHeight));
    }
    list.focus({ preventScroll: true });
  }, [scrollable]);

  return (
    <section aria-label="Recommended courses" className="course-list mt-6">
      <h2 className="course-list-title">Recommended{term && ` for ${term}`}</h2>
      <ul
        id={listId}
        ref={listRef}
        className={scrollable ? 'course-list-scroll' : undefined}
        aria-label={scrollable ? 'All recommended courses' : undefined}
        tabIndex={scrollable ? 0 : undefined}
      >
        {visibleCourses.map((course) => (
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
      {hasMore && (
        <div className={scrollable ? 'course-list-footer' : 'course-list-footer course-list-footer-preview'}>
          <button
            type="button"
            aria-expanded={scrollable}
            aria-controls={listId}
            onClick={() => setExpanded(!scrollable)}
            className="course-list-more"
          >
            {scrollable ? 'Show less' : 'Show more'}
          </button>
        </div>
      )}
    </section>
  );
}
