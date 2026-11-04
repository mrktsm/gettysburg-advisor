import type { CourseCardData } from '../types/course';
import { availability } from '../chat/seats';
import { cn } from '../lib/utils';

/**
 * What course details say about a course: its description, why it's here, prerequisites, and
 * sections, as the course details panel shows them.
 */
export function CourseInfo({ course }: { course: CourseCardData }) {
  return (
    <>
      <p className="course-panel-description">{course.description}</p>

      {/* Label and value rows split by hairlines, like the rows of the course list. */}
      <dl className="course-panel-rows">
        {course.reason && (
          <div>
            <dt>Why it’s here</dt>
            <dd>
              {course.tag && <span className={cn('course-tag', `course-tag-${course.tag.replace(' ', '').toLowerCase()}`)}>{course.tag}</span>}
              {course.reason}
            </dd>
          </div>
        )}
        <div><dt>Prerequisites</dt><dd>{course.prerequisites}</dd></div>
        {course.restrictions && <div><dt>Restrictions</dt><dd>{course.restrictions}</dd></div>}
        {course.curriculum && course.curriculum.length > 0 && (
          <div><dt>Counts toward</dt><dd>{course.curriculum.join(', ')}</dd></div>
        )}
      </dl>

      <h3 className="course-panel-label">{course.sections.length === 1 ? 'Section' : 'Sections'}</h3>
      {course.sections.length > 0 ? (
        <ul className="course-panel-sections">
          {course.sections.map((section) => {
            const status = availability(section);
            return (
              <li key={section.name}>
                <p className="course-panel-section-top">
                  <span>{section.schedule.split('; ').map((part) => <span key={part} className="block">{part}</span>)}</span>
                  <span className={`course-seats-${status.tone}`}>{status.label}</span>
                </p>
                <p className="course-panel-muted">Section {section.name} · {section.instructor} · {section.location}</p>
                {section.notes && <p className="course-panel-note">{section.notes}</p>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="course-panel-muted">Sections are not listed yet.</p>
      )}
    </>
  );
}
