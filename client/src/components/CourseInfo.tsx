import type { CourseCardData } from '../types/course';
import { availability } from '../chat/seats';
import { cn } from '../lib/utils';

/**
 * What course details say about a course: its description, why it's here, prerequisites, and
 * sections. Shared by the details panel and the plan, which shows it in place of the week.
 * `plannedSection` marks the section the student has in their plan, when it's there.
 */
export function CourseInfo({ course, plannedSection }: { course: CourseCardData; plannedSection?: string }) {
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
              <li key={section.name} className={cn(section.name === plannedSection && 'course-panel-section-planned')}>
                <p className="course-panel-section-top">
                  <span>{section.schedule.split('; ').map((part) => <span key={part} className="block">{part}</span>)}</span>
                  <span className={`course-seats-${status.tone}`}>{status.label}</span>
                </p>
                <p className="course-panel-muted">
                  {section.name === plannedSection && <strong className="course-panel-planned">In your plan · </strong>}
                  Section {section.name} · {section.instructor} · {section.location}
                </p>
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
