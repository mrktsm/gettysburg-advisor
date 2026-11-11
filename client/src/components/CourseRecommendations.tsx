import { useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

/** Cards shown before "Show more courses" — matches the usual six-course
 * suggestion (`prompt.py`'s "A usual semester is six courses"), so a normal
 * list shows in full; past this, a longer list is collapsed rather than
 * pushing the composer far down the page. */
const VISIBLE_AT_FIRST = 6;

export function CourseRecommendations({ courses, onAsk }: { courses: CourseCardData[]; onAsk: (text: string) => void }) {
  const { openId, saved, open, toggleSave } = useCoursePanel();
  const term = courses[0]?.term;
  const [expanded, setExpanded] = useState(false);
  const hasMore = courses.length > VISIBLE_AT_FIRST;
  const shown = expanded || !hasMore ? courses : courses.slice(0, VISIBLE_AT_FIRST);

  return (
    <section aria-label="Recommended courses" className="course-list mt-6">
      <h2 className="course-list-title">Recommended{term && ` for ${term}`}</h2>
      <ul>
        {shown.map((course) => (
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
      </ul>
      {hasMore && !expanded ? (
        <button type="button" onClick={() => setExpanded(true)} className="course-list-more">
          Show more courses
          <ChevronDown aria-hidden="true" />
        </button>
      ) : (
        // Once every card from this list is visible, offer to ask the advisor for a
        // different, additional set rather than just re-revealing the same ones.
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
