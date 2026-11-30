import { Check } from 'lucide-react';
import { useCoursePanel } from '../chat/coursePanel';

/** A durable receipt of an edit that was actually applied, in the order it happened. */
export function PlannerNotice({ text }: { text: string }) {
  const { planOpen, togglePlan } = useCoursePanel();
  return (
    <div className="planner-notice">
      <Check aria-hidden="true" />
      <p>{text}</p>
      {!planOpen && <button type="button" onClick={togglePlan}>View plan</button>}
    </div>
  );
}
