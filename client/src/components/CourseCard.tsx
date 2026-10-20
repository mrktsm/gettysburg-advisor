import { useId } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Check, ChevronDown, Plus } from 'lucide-react';
import type { CourseCardData } from '../types/course';
import { parseSchedule, shortSchedule } from '../chat/schedule';
import { cn } from '../lib/utils';
import { GettysburgLogo } from './GettysburgLogo';

type CourseCardProps = {
  course: CourseCardData;
  saved: boolean;
  open: boolean;
  onToggleSave: () => void;
  onToggleOpen: () => void;
  onAsk: (text: string) => void;
};

type Section = CourseCardData['sections'][number];

function availability(section: Section) {
  if (section.seats === 0) return { label: 'Full', tone: 'full' } as const;
  if (section.seats / section.capacity <= 0.15) return { label: `${section.seats} left`, tone: 'low' } as const;
  return { label: `${section.seats} open`, tone: 'open' } as const;
}

/** One course as a row in the recommendations list, with explicit controls for details and the plan. */
export function CourseCard({ course, saved, open, onToggleSave, onToggleOpen, onAsk }: CourseCardProps) {
  const detailsId = useId();
  const section = course.sections[0];
  const meetings = section ? parseSchedule(section.schedule) : [];
  const status = section && availability(section);
  const full = course.sections.length > 0 && course.sections.every((item) => item.seats === 0);

  return (
    <li className={cn('course-row', open && 'course-row-open')}>
      <div className="course-row-main">
        <div className="course-row-body">
          <GettysburgLogo />
          <span className="course-row-head">
            <h3 className="course-row-title">
              {course.title}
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
          <div className="course-row-actions">
            <button type="button" aria-expanded={open} aria-controls={detailsId} onClick={onToggleOpen} className="course-row-link">
              {open ? 'Hide details' : 'Details'}
              <ChevronDown aria-hidden="true" />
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
          aria-label={`${saved ? 'Remove' : 'Add'} ${course.code} ${saved ? 'from' : 'to'} plan`}
          aria-pressed={saved}
          onClick={onToggleSave}
          className={cn('course-save', saved && 'course-save-on')}
        >
          {saved ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={detailsId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="course-details">
              <p>{course.description}</p>
              <dl>
                <div><dt>Prerequisites</dt><dd>{course.prerequisites}</dd></div>
                {course.restrictions && <div><dt>Restrictions</dt><dd>{course.restrictions}</dd></div>}
                <div><dt>Credits</dt><dd>{course.credits}</dd></div>
                {course.curriculum && course.curriculum.length > 0 && (
                  <div><dt>Curriculum</dt><dd>{course.curriculum.join(', ')}</dd></div>
                )}
                {course.sections.map((item) => (
                  <div key={item.name}>
                    <dt>Section {item.name}</dt>
                    <dd>
                      {item.instructor} · {item.schedule} · {item.location}
                      <span className="block">{item.capacity - item.seats} of {item.capacity} enrolled{item.notes && ` · ${item.notes}`}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}
