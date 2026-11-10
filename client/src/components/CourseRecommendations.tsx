import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';
import { useCoursePanel } from '../chat/coursePanel';

export function CourseRecommendations({ courses, onAsk }: { courses: CourseCardData[]; onAsk: (text: string) => void }) {
  const { openId, saved, open, toggleSave } = useCoursePanel();
  const term = courses[0]?.term;

  return (
    <section aria-label="Recommended courses" className="course-list mt-6">
      <h2 className="course-list-title">Recommended{term && ` for ${term}`}</h2>
      <ul>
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
      </ul>
    </section>
  );
}
