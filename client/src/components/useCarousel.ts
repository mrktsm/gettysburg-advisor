import { useCallback, useState } from 'react';

/**
 * Where a slide sits relative to the visible one: 0 is on screen, -1 just off to the
 * left, 1 just off to the right. Wraps around, so the carousel loops forever.
 */
function offsetOf(index: number, current: number, count: number) {
  const offset = (((index - current) % count) + count) % count;
  return offset > count / 2 ? offset - count : offset;
}

type CarouselState = {
  current: number;
  /** Each slide's position, in slide widths from the visible one. */
  offsets: number[];
  /** Whether each slide animates to its new position or jumps there unseen. */
  animate: boolean[];
  /** Bumped for a slide that fades in instead of sliding, to replay its fade. */
  fades: number[];
};

function initialState(count: number): CarouselState {
  return {
    current: 0,
    offsets: Array.from({ length: count }, (_, index) => offsetOf(index, 0, count)),
    animate: Array(count).fill(false),
    fades: Array(count).fill(0),
  };
}

function moveTo(previous: CarouselState, target: number): CarouselState {
  const count = previous.offsets.length;
  if (target === previous.current) return previous;

  const offsets = previous.offsets.map((_, index) => offsetOf(index, target, count));

  if (Math.abs(offsetOf(target, previous.current, count)) === 1) {
    return {
      current: target,
      offsets,
      // Only slides moving one step travel through the frame; the rest wrap around unseen.
      animate: offsets.map((offset, index) => Math.abs(offset - previous.offsets[index]) <= 1),
      fades: previous.fades,
    };
  }

  // Further away: keep the old slide in place underneath while the new one fades in over it.
  offsets[previous.current] = 0;
  return {
    current: target,
    offsets,
    animate: Array(count).fill(false),
    fades: previous.fades.map((fade, index) => (index === target ? fade + 1 : fade)),
  };
}

/**
 * A looping carousel of `count` slides. Neighbours slide in; a jump further than one
 * slide fades the target in over the current one, so nothing sweeps across the frame.
 */
export function useCarousel(count: number) {
  const [state, setState] = useState(() => initialState(count));

  const goTo = useCallback((target: number) => setState((previous) => moveTo(previous, target)), []);

  const step = useCallback(
    (direction: 1 | -1) =>
      setState((previous) => moveTo(previous, (previous.current + direction + count) % count)),
    [count],
  );

  return { ...state, goTo, step };
}
