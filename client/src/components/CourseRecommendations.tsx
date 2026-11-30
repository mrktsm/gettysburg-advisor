import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

const PREVIEW_COUNT = 3;
const EXPANDED_COUNT = PREVIEW_COUNT + 1;
const NEXT_COURSE_PEEK = 44;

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
  const scrollable = expanded && courses.length > EXPANDED_COUNT;
  const visibleCourses = expanded ? courses : courses.slice(0, PREVIEW_COUNT);
  const peekCourseId = scrollable ? courses[EXPANDED_COUNT].id : null;

  useLayoutEffect(() => {
    const list = listRef.current;
    const peekCourse = list?.children.item(EXPANDED_COUNT);
    if (!scrollable || !list || !(peekCourse instanceof HTMLElement)) return;

    const fit = () => {
      list.style.maxHeight = `${peekCourse.offsetTop + NEXT_COURSE_PEEK}px`;
    };
    fit();

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    for (const row of Array.from(list.children).slice(0, EXPANDED_COUNT)) observer?.observe(row);
    return () => {
      observer?.disconnect();
      list.style.removeProperty('max-height');
    };
  }, [scrollable, peekCourseId]);

  return (
    <section aria-label="Recommended courses" className="course-list mt-6">
      <h2 className="course-list-title">Recommended{term && ` for ${term}`}</h2>
      <ul
        id={listId}
        ref={listRef}
        className={scrollable ? 'course-list-scroll scroll-fade' : undefined}
        aria-label={expanded ? 'All recommended courses' : undefined}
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
        <div className={expanded ? 'course-list-footer' : 'course-list-footer course-list-footer-preview'}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((value) => !value)}
            className="course-list-more"
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        </div>
      )}
    </section>
  );
}
