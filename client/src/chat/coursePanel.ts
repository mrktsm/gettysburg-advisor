import { createContext, useContext } from 'react';
import type { RetentionStatus } from '../session/tabState';
import type { CourseCardData } from '../types/course';
import type { PlanEntry, PlanOutcome, Slot } from './plan';

/** Where open course details are shown: over the chat with the composer still in reach (wide screens), beside it, or as a phone sheet. */
export type CoursePanelLayout = 'side' | 'modal' | 'sheet';

export type CoursePanelState = {
  retentionStatus?: RetentionStatus;
  retrySave?: () => void;
  openId: string | null;
  saved: string[];
  plan: PlanEntry[];
  planOpen: boolean;
  /** The term the plan shows: the one last added to, until the student picks another. */
  planTerm: string | null;
  /** What each request to the advisor to add courses did, by the key of the reply it came in. */
  planOutcomes: Record<string, PlanOutcome>;
  showPlanTerm: (term: string) => void;
  /** Opens a course from a list; the panel can step through the rest of that list. `anchor` is what was clicked, which its card opens next to. */
  open: (course: CourseCardData, list: CourseCardData[], anchor?: HTMLElement) => void;
  close: () => void;
  /** The plan button on a course the details show: adds it to the week, or takes it out of the plan. */
  toggleSave: (course: CourseCardData) => void;
  /**
   * The card's two buttons: puts a course on the week or among the alternatives. A course in the other
   * place moves there; a course already in that place comes out of the plan.
   */
  setCourseSlot: (course: CourseCardData, slot: Slot) => void;
  togglePlan: () => void;
  removeFromPlan: (courseId: string) => void;
  chooseSection: (courseId: string, section: string) => void;
  /** Puts a planned course on the week or among the alternatives. */
  moveInPlan: (courseId: string, slot: Slot) => void;
};

export const CoursePanelContext = createContext<CoursePanelState | null>(null);

export function useCoursePanel() {
  const state = useContext(CoursePanelContext);
  if (!state) throw new Error('useCoursePanel must be used inside CoursePanelProvider');
  return state;
}
