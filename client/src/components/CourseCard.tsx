import { ArrowUpRight, Bookmark, BookmarkPlus, Check, Plus } from 'lucide-react';
import type { CourseCardData } from '../types/course';
import type { Slot } from '../chat/plan';
import { parseSchedule, shortSchedule } from '../chat/schedule';
import { cn } from '../lib/utils';
import { GettysburgLogo } from './GettysburgLogo';

type CourseCardProps = {
  course: CourseCardData;
  /** Where the course sits in the student's plan: on the week, among the alternatives, or nowhere. */
  slot: Slot | null;
  open: boolean;
  /** Puts the course in that place, moves it there from the other, or takes it out if it is already there. */
  onSetSlot: (slot: Slot) => void;
  /** Opens or closes the course's details; `anchor` is what was clicked, which a details card opens next to. */
  onToggleOpen: (anchor: HTMLElement) => void;
  onAsk: (text: string) => void;
};

/** One course as a row in the recommendations list, kept as compact as possible — the title, which
 *  opens the course's details in the panel beside the chat (see CourseDetailsPanel), and two buttons:
 *  one puts the course in the plan, the other keeps it as an alternative. */
export function CourseCard({ course, slot, open, onSetSlot, onToggleOpen, onAsk }: CourseCardProps) {
  const section = course.sections[0];
  const meetings = section ? parseSchedule(section.schedule) : [];
  const full = course.sections.length > 0 && course.sections.every((item) => item.seats === 0);
  // Taking an already-added course back out never needs the eligibility check — only adding does.
  const canAdd = slot !== null || course.eligible;
  const ineligibleTitle = !canAdd ? course.ineligible_reason ?? 'Prerequisites not met' : undefined;
  const notEligible = `not eligible — ${course.ineligible_reason ?? 'prerequisites not met'}`;
  const inPlan = slot === 'week';
  const isAlternative = slot === 'alternative';

  return (
    <li className={cn('course-row', open && 'course-row-open')}>
      <div className="course-row-main">
        <div className="course-row-body">
          <GettysburgLogo />
          <span className="course-row-head">
            <h3 className="course-row-title">
              {/* The title is the only way to open details now — no separate labeled button. */}
              <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={(event) => onToggleOpen(event.currentTarget)} className="course-row-name">
                {course.title}
              </button>
              {course.tag && <span className={cn('course-tag', `course-tag-${course.tag.replace(' ', '').toLowerCase()}`)}>{course.tag}</span>}
            </h3>
            <span className="course-row-sub">
              <span className="course-row-code">{course.code}</span>
              <span className="course-row-when">{section ? (meetings.length > 0 ? shortSchedule(meetings) : section.schedule) : 'Sections not yet listed'}</span>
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
            <button
              type="button"
              aria-label={!canAdd ? `${course.code}: ${notEligible}` : inPlan ? `Remove ${course.code} from plan` : isAlternative ? `Move ${course.code} to plan` : `Add ${course.code} to plan`}
              aria-pressed={inPlan}
              disabled={!canAdd}
              title={ineligibleTitle ?? (inPlan ? 'Remove from plan' : isAlternative ? 'Move to plan' : 'Add to plan')}
              onClick={() => onSetSlot('week')}
              className={cn('course-plan-pill', inPlan && 'course-plan-pill-on')}
            >
              {inPlan ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {inPlan ? 'In plan' : 'Add to plan'}
            </button>
            <button
              type="button"
              aria-label={!canAdd ? `${course.code} as an alternative: ${notEligible}` : isAlternative ? `Remove ${course.code} from alternatives` : inPlan ? `Move ${course.code} to alternatives` : `Add ${course.code} as an alternative`}
              aria-pressed={isAlternative}
              disabled={!canAdd}
              title={ineligibleTitle ?? (isAlternative ? 'Remove from alternatives' : inPlan ? 'Move to alternatives' : 'Save as an alternative')}
              onClick={() => onSetSlot('alternative')}
              className={cn('course-plan-pill', isAlternative && 'course-plan-pill-on')}
            >
              {isAlternative ? <Bookmark aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />}
              {isAlternative ? 'Alternative' : 'Add as alternative'}
            </button>
            {full && (
              <button type="button" onClick={() => onAsk(`Are there other open sections of ${course.code}, or a similar course with seats?`)} className="course-row-link">
                Find open sections
                <ArrowUpRight aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
