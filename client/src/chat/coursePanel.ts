import { createContext, useContext } from 'react';
import type { CourseCardData } from '../types/course';

/** Where open course details are shown: beside the chat, over it with the composer still in reach, or as a phone sheet. */
export type CoursePanelLayout = 'side' | 'modal' | 'sheet';

export type CoursePanelState = {
  openId: string | null;
  saved: string[];
  /** Opens a course from a list; the panel can step through the rest of that list. */
  open: (course: CourseCardData, list: CourseCardData[]) => void;
  close: () => void;
  toggleSave: (course: CourseCardData) => void;
};

export const CoursePanelContext = createContext<CoursePanelState | null>(null);

export function useCoursePanel() {
  const state = useContext(CoursePanelContext);
  if (!state) throw new Error('useCoursePanel must be used inside CoursePanelProvider');
  return state;
}
