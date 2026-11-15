import { ArrowUpRight, Ban, Check, ChevronRight, Plus } from 'lucide-react';
import type { CourseCardData } from '../types/course';
import { parseSchedule, shortSchedule } from '../chat/schedule';
import { availability } from '../chat/seats';
import { cn } from '../lib/utils';
import { GettysburgLogo } from './GettysburgLogo';

type CourseCardProps = {
  course: CourseCardData;
  saved: boolean;
  open: boolean;
  onToggleSave: () => void;
  /** Opens or closes the course's details; `anchor` is what was clicked, which a details card opens next to. */
  onToggleOpen: (anchor: HTMLElement) => void;
  onAsk: (text: string) => void;
};

/** One course as a row in the recommendations list, with explicit controls for details and the plan.
 *  Details open in the course panel beside the chat (see CourseDetailsPanel), so the row never grows. */
export function CourseCard({ course, saved, open, onToggleSave, onToggleOpen, onAsk }: CourseCardProps) {
  const section = course.sections[0];
  const meetings = section ? parseSchedule(section.schedule) : [];
  const status = section && availability(section);
  const full = course.sections.length > 0 && course.sections.every((item) => item.seats === 0);
  // Removing an already-added course never needs the eligibility check below — only adding does.
  const canAdd = saved || course.eligible;

  return (
    <li className={cn('course-row', open && 'course-row-open')}>
      <div className="course-row-main">
        <div className="course-row-body">
          <GettysburgLogo />
          <span className="course-row-head">
            <h3 className="course-row-title">
              {/* The title opens the details too, since it's where people click first. */}
              <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={(event) => onToggleOpen(event.currentTarget)} className="course-row-name">
                {course.title}
              </button>
              {course.tag && <span className={cn('course-tag', `course-tag-${course.tag.replace(' ', '').toLowerCase()}`)}>{course.tag}</span>}
            </h3>
            <span className="course-row-sub">
              <span className="course-row-code">{course.code}</span>
              <span className="course-row-when">{section ? (meetings.length > 0 ? shortSchedule(meetings) : section.schedule) : 'Sections not yet listed'}</span>
              {status && <span className={cn('course-row-seats', `course-seats-${status.tone}`)}>{status.label}</span>}
            </span>
          </span>
          {/* Phones give the schedule its own full-width line under the G. */}
          {section && <p aria-hidden="true" className="course-row-when-full">{meetings.length > 0 ? shortSchedule(meetings) : section.schedule}</p>}
          <p className="course-row-reason">{course.reason ?? course.summary}</p>
          {!course.eligible && (
            <p className="course-row-ineligible" role="status">
              {course.ineligible_reason
                ? `You haven't met this course's prerequisite: ${course.ineligible_reason}`
                : "You haven't met this course's prerequisite."}
            </p>
          )}
          <div className="course-row-actions">
            <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={(event) => onToggleOpen(event.currentTarget)} className="course-row-link">
              {open ? 'Hide details' : 'Details'}
              <ChevronRight aria-hidden="true" />
            </button>
            {full && (
              <button type="button" onClick={() => onAsk(`Are there other open sections of ${course.code}, or a similar course with seats?`)} className="course-row-link">
                Find open sections
                <ArrowUpRight aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          aria-label={
            saved ? `Remove ${course.code} from plan`
              : canAdd ? `Add ${course.code} to plan`
              : `${course.code}: not eligible — ${course.ineligible_reason ?? 'prerequisites not met'}`
          }
          aria-pressed={saved}
          aria-disabled={!canAdd || undefined}
          disabled={!canAdd}
          title={!canAdd ? course.ineligible_reason ?? 'Prerequisites not met' : undefined}
          onClick={onToggleSave}
          className={cn('course-save', saved && 'course-save-on', !canAdd && 'course-save-disabled')}
        >
          {saved ? <Check aria-hidden="true" /> : canAdd ? <Plus aria-hidden="true" /> : <Ban aria-hidden="true" />}
        </button>
      </div>
    </li>
  );
}
