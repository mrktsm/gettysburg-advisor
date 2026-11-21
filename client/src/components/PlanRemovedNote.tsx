import { CalendarX } from 'lucide-react';
import { useCoursePanel } from '../chat/coursePanel';
import type { PlanRemoval } from '../types';

type PlanRemovedNoteProps = {
  /** What the advisor was asked to remove — removal is synchronous and has no
   * already-there/overlap cases to track, so unlike `PlanAddedNote` this never needs an
   * async "outcome" lookup; what was asked is exactly what to show. */
  courses: PlanRemoval[];
};

/** Under a reply that took courses off the plan: what came out, with a way to see the plan. */
export function PlanRemovedNote({ courses }: PlanRemovedNoteProps) {
  const { planOpen, togglePlan } = useCoursePanel();
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-gburg-blue/[0.05] px-4 py-3 font-ui text-[15px] text-gburg-ink">
      <CalendarX className="size-4 shrink-0 text-gburg-blue" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="text-gburg-gray">Removed from your plan: </span>
        {courses.map((course) => course.code).join(', ')}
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
