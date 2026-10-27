import { useEffect, useRef, type ReactNode } from 'react';
import { Printer, X } from 'lucide-react';
import type { CourseStatus, Summary } from '../types/summary';
import './summary.css';

const STATUS_LABEL: Record<CourseStatus, string> = {
  planning: 'Planning to take',
  considering: 'Considering',
  ruled_out: 'Ruled out',
  completed: 'Completed',
  mentioned: 'Mentioned',
};

const SOURCE_LABEL = { student: 'Student', assistant: 'Assistant', both: 'Student and assistant' } as const;

type SummaryPanelProps = {
  summary: Summary;
  onClose: () => void;
};

/** The summary in a window over the chat, with a print button for the advisor meeting. */
export function SummaryPanel({ summary, onClose }: SummaryPanelProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const reported = summary.student_reported;
  const facts: [string, string[]][] = [
    ['Major', reported.majors],
    ['Minor', reported.minors],
    ['Completed courses', reported.completed_courses],
    ['Interests', reported.interests],
    ['Other', reported.notes],
  ];
  const stated = facts.filter(([, values]) => values.length > 0);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/25 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Advising summary"
        onClick={(event) => event.stopPropagation()}
        className="summary-print flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white font-sans text-gburg-ink shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-black/10 px-6 py-5">
          <div>
            <h2 className="font-serif text-[22px] text-gburg-blue">Advising summary</h2>
            <p className="mt-1 text-[13px] text-gburg-gray">Generated {summary.generated_at}</p>
          </div>
          <div className="summary-no-print flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-2 rounded-full border border-black/10 px-3 py-1.5 text-[13px] hover:bg-black/5"
            >
              <Printer className="size-4" aria-hidden="true" /> Print
            </button>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close summary" className="rounded-full p-1.5 hover:bg-black/5">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="space-y-6 overflow-y-auto px-6 py-5 text-[15px] leading-relaxed">
          {summary.overview && <p>{summary.overview}</p>}

          <Section title="Student reported (unverified)" empty="Nothing about the student was shared." show={stated.length > 0}>
            <dl className="space-y-1">
              {stated.map(([label, values]) => (
                <div key={label} className="flex gap-2">
                  <dt className="w-40 shrink-0 text-gburg-gray">{label}</dt>
                  <dd>{values.join(', ')}</dd>
                </div>
              ))}
            </dl>
            {summary.completed_not_matched.length > 0 && (
              <p className="mt-2 text-[13px] text-gburg-gray">
                Completed courses not matched to the catalog: {summary.completed_not_matched.join(', ')}
              </p>
            )}
          </Section>

          <Section title="Courses discussed" empty="No specific courses came up." show={summary.courses.length > 0}>
            <ul className="space-y-3">
              {summary.courses.map((course) => (
                <li key={`${course.code}-${course.term}`}>
                  <p className="font-medium">
                    {course.code} · {course.title}
                    {course.term && <span className="font-normal text-gburg-gray"> · {course.term}</span>}
                    <span className="ml-2 rounded-full bg-gburg-sand px-2 py-0.5 text-[12px] font-normal">{STATUS_LABEL[course.status]}</span>
                  </p>
                  {course.why && <p>{course.why}</p>}
                  <p className="text-[13px] text-gburg-gray">
                    Prerequisites: {course.prerequisites}
                    {course.offered_that_term === false && ' Not offered that term.'}
                  </p>
                </li>
              ))}
            </ul>
            {summary.courses_not_in_catalog.length > 0 && (
              <p className="mt-3 text-[13px] text-gburg-gray">
                Not found in the catalog: {summary.courses_not_in_catalog.join(', ')}
              </p>
            )}
          </Section>

          {summary.topics.length > 0 && (
            <Section title="Other topics, as discussed in the chat" show>
              <ul className="space-y-3">
                {summary.topics.map((topic) => (
                  <li key={topic.title}>
                    <p className="font-medium">
                      {topic.title}
                      <span className="ml-2 text-[12px] font-normal text-gburg-gray">{SOURCE_LABEL[topic.source]}</span>
                    </p>
                    <p>{topic.summary}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Questions for your advisor" empty="No open questions." show={summary.open_questions.length > 0}>
            <ul className="list-disc space-y-1 pl-5">
              {summary.open_questions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          </Section>

          <ul className="space-y-1 border-t border-black/10 pt-4 text-[13px] text-gburg-gray">
            {summary.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function Section({ title, show, empty, children }: { title: string; show: boolean; empty?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[12px] font-medium uppercase tracking-wide text-gburg-blue">{title}</h3>
      {show ? children : <p className="text-gburg-gray">{empty}</p>}
    </section>
  );
}
