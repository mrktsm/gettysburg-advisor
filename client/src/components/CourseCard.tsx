import { ArrowUpRight, Check, ListChecks, ListEnd, Plus } from 'lucide-react';
import type { CourseCardData } from '../types/course';
import type { Slot } from '../chat/plan';
import { parseSchedule, shortSchedule } from '../chat/schedule';
import { cn } from '../lib/utils';
import { ActionTooltip } from './ActionTooltip';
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

/** A compact course row with details on the title and quick access to the week and alternatives. */
export function CourseCard({ course, slot, open, onSetSlot, onToggleOpen, onAsk }: CourseCardProps) {
  const section = course.sections[0];
  const meetings = section ? parseSchedule(section.schedule) : [];
  const full = course.sections.length > 0 && course.sections.every((item) => item.seats === 0);
  const inPlan = slot === 'week';
  const isAlternative = slot === 'alternative';
  const alternativeLabel = isAlternative ? 'Remove from alternatives' : inPlan ? 'Move to alternatives' : 'Add as alternative';

  return (
    <li className={cn('course-row', open && 'course-row-open')}>
      <div className="course-row-main">
        <div className="course-row-body">
          <GettysburgLogo />
          <div className="course-row-head">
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
          </div>
          <div className="course-row-quick-actions">
            <ActionTooltip
              label={alternativeLabel}
              aria-label={isAlternative ? `Remove ${course.code} from alternatives` : inPlan ? `Move ${course.code} to alternatives` : `Add ${course.code} as an alternative`}
              aria-pressed={isAlternative}
              onClick={() => onSetSlot('alternative')}
              className="course-save-alternative"
            >
              {isAlternative ? <ListChecks aria-hidden="true" /> : <ListEnd aria-hidden="true" />}
            </ActionTooltip>
            <button
              type="button"
              aria-label={inPlan ? `Remove ${course.code} from plan` : isAlternative ? `Move ${course.code} to plan` : `Add ${course.code} to plan`}
              aria-pressed={inPlan}
              title={inPlan ? 'Remove from plan' : isAlternative ? 'Move to plan' : 'Add to plan'}
              onClick={() => onSetSlot('week')}
              className={cn('course-save', isAlternative && 'course-save-off')}
            >
              {inPlan ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
            </button>
          </div>
          {/* Phones give the schedule its own full-width line under the G. */}
          {section && <p aria-hidden="true" className="course-row-when-full">{meetings.length > 0 ? shortSchedule(meetings) : section.schedule}</p>}
          <p className="course-row-reason">{course.reason ?? course.summary}</p>
          {!course.eligible && (
            <p className="course-row-prerequisite">
              <span>{course.prerequisites ? `Prerequisites: ${course.prerequisites}` : 'Check the catalog for prerequisites.'}</span>
              <span className="course-row-ineligible">Prerequisite not met</span>
            </p>
          )}
          {full && (
            <button type="button" onClick={() => onAsk(`Are there other open sections of ${course.code}, or a similar course with seats?`)} className="course-row-link course-row-open-sections">
              Find open sections
              <ArrowUpRight aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
