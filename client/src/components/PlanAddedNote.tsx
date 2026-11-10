import { CalendarCheck } from 'lucide-react';
import { useCoursePanel } from '../chat/coursePanel';
import type { CourseCardData } from '../types/course';

type PlanAddedNoteProps = {
  /** Names the reply and place in it this came from, so the plan can say what it did with it. */
  requestKey: string;
  /** What the advisor was asked to add; shown until the plan has answered. */
  courses: CourseCardData[];
};

/** Under a reply that put courses in the plan: what went in and what did not, with a way to see the plan. */
export function PlanAddedNote({ requestKey, courses }: PlanAddedNoteProps) {
  const { planOpen, togglePlan, planOutcomes } = useCoursePanel();
  const outcome = planOutcomes[requestKey] ?? { added: courses.map((course) => course.code), notAdded: [] };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-gburg-blue/[0.05] px-4 py-3 font-ui text-[15px] text-gburg-ink">
      <CalendarCheck className="size-4 shrink-0 text-gburg-blue" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {outcome.added.length > 0 && (
          <span className="block">
            <span className="text-gburg-gray">Added to your plan: </span>
            {outcome.added.join(', ')}
          </span>
        )}
        {outcome.notAdded.map((text) => (
          <span key={text} className="block text-gburg-gray">{text}</span>
        ))}
      </span>
      {!planOpen && (
        <button
          type="button"
          onClick={togglePlan}
          className="rounded-full border border-black/10 bg-white px-3 py-1 text-[13px] text-gburg-blue hover:bg-[#f5f6f8]"
        >
          View plan
        </button>
      )}
    </div>
  );
}
