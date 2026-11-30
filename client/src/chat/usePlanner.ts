import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { PlannerEvent, PlannerSnapshot } from '../types/planner';
import { byTermDate, type PlanEntry } from './plan';

export type PlannerController = ReturnType<typeof usePlanner>;

/** Shared by manual controls and streamed AI edits; refs make same-tick edits visible immediately. */
export function usePlanner(initialEntries: PlanEntry[] = [], initialOpen = false, initialTerm: string | null = null) {
  const [snapshot, setSnapshot] = useState<PlannerSnapshot>(() => ({ revision: 0, entries: initialEntries, open: initialOpen, term: initialTerm }));
  const current = useRef(snapshot);
  const [focusId, setFocusId] = useState<string | undefined>();

  const edit = useCallback((change: (state: PlannerSnapshot) => PlannerSnapshot) => {
    const before = current.current;
    const after = change(before);
    if (after === before) return;
    const next = { ...after, revision: before.revision + 1 };
    current.current = next;
    setSnapshot(next);
    setFocusId(undefined);
  }, []);

  const setPlan: Dispatch<SetStateAction<PlanEntry[]>> = useCallback((value) => edit((state) => {
    const entries = typeof value === 'function' ? value(state.entries) : value;
    if (entries === state.entries) return state;
    const term = state.term && entries.some((entry) => entry.course.term === state.term)
      ? state.term : [...new Set(entries.map((entry) => entry.course.term))].sort(byTermDate).at(-1) ?? null;
    return { ...state, entries, term };
  }), [edit]);
  const setPlanTerm: Dispatch<SetStateAction<string | null>> = useCallback((value) => edit((state) => {
    const term = typeof value === 'function' ? value(state.term) : value;
    return term === state.term ? state : { ...state, term };
  }), [edit]);
  const setPlanOpen: Dispatch<SetStateAction<boolean>> = useCallback((value) => edit((state) => {
    const open = typeof value === 'function' ? value(state.open) : value;
    return open === state.open ? state : { ...state, open };
  }), [edit]);
  const getSnapshot = useCallback(() => current.current, []);
  const apply = useCallback((event: PlannerEvent) => {
    if (event.baseRevision !== current.current.revision) {
      throw new Error('Your plan changed while the advisor was editing it. Send your request again to use the latest plan.');
    }
    current.current = event.planner;
    setSnapshot(event.planner);
    setFocusId(event.focusId);
  }, []);
  const reset = useCallback(() => {
    const next: PlannerSnapshot = { revision: 0, entries: [], term: null, open: false };
    current.current = next;
    setSnapshot(next);
    setFocusId(undefined);
  }, []);

  return { snapshot, focusId, getSnapshot, apply, reset, setPlan, setPlanTerm, setPlanOpen };
}
