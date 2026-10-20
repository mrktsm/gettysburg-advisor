import { useState } from 'react';
import type { CourseCardData } from '../types/course';
import { CourseCard } from './CourseCard';

export function CourseRecommendations({ courses, onAsk }: { courses: CourseCardData[]; onAsk: (text: string) => void }) {
  const [saved, setSaved] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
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
            onToggleOpen={() => setOpenId((current) => current === course.id ? null : course.id)}
            onToggleSave={() => setSaved((current) => current.includes(course.id) ? current.filter((id) => id !== course.id) : [...current, course.id])}
          />
        ))}
      </ul>
    </section>
  );
}
