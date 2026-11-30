import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';

const EASE = [0.22, 1, 0.36, 1] as const;
/** The card's widest, and the narrowest it goes to fit beside its anchor before covering it instead. */
const MAX_WIDTH = 400;
const MIN_WIDTH = 320;
const GAP = 12;
const EDGE = 16;

/** Room kept clear at the bottom for the composer when centered, since it stays usable above the dim. */
const COMPOSER_ROOM = 140;

type Props = {
  /** What opened the card: it sits beside this, and Escape returns focus to it. Without one it's centered. */
  anchor?: HTMLElement | null;
  /** Space at the bottom of the window to keep clear, such as for the chat's composer. */
  clearBottom?: number;
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * A course's details in a card, like a calendar event's. Beside an anchor it goes to the anchor's
 * right where there's room, else its left, narrowing to fit, and otherwise over it, following the
 * anchor as things scroll. Without an anchor it's centered over a light dim, like a small modal,
 * clear of the composer. Either way it stays inside the window. Focus moves to the card itself.
 * A press elsewhere or Escape closes it, and Escape closes only the card, not a
 * panel underneath.
 */
export function CoursePopover({ anchor, clearBottom = EDGE, labelledBy, onClose, children }: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const position = () => {
      const card = cardRef.current;
      if (!card) return;
      const viewport = window.innerWidth;
      if (!anchor) {
        const width = Math.min(MAX_WIDTH + 60, viewport - 2 * EDGE);
        card.style.width = `${width}px`;
        const room = window.innerHeight - COMPOSER_ROOM;
        setPlace({ left: (viewport - width) / 2, top: Math.max(EDGE, (room - card.offsetHeight) / 2), width });
        return;
      }
      const box = anchor.getBoundingClientRect();
      const right = viewport - EDGE - (box.right + GAP);
      const left = box.left - GAP - EDGE;
      let width: number;
      let x: number;
      if (right >= MIN_WIDTH) {
        width = Math.min(MAX_WIDTH, right);
        x = box.right + GAP;
      } else if (left >= MIN_WIDTH) {
        width = Math.min(MAX_WIDTH, left);
        x = box.left - GAP - width;
      } else {
        width = Math.min(MAX_WIDTH, viewport - 2 * EDGE);
        x = Math.min(Math.max(EDGE, box.right - width), viewport - width - EDGE);
      }
      // Measured at its final width, since narrowing it makes it taller.
      card.style.width = `${width}px`;
      const height = card.offsetHeight;
      const y = Math.max(EDGE, Math.min(box.top - 8, window.innerHeight - height - clearBottom));
      setPlace({ left: x, top: y, width });
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [anchor, clearBottom]);

  // Focus moves in once the card is placed; while it's still hidden for measuring, it can't take focus.
  const placed = place !== null;
  useEffect(() => {
    if (placed) cardRef.current?.focus({ preventScroll: true });
  }, [placed]);

  // A press anywhere else closes it; pressing what opened it is left to that control, which toggles.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!cardRef.current?.contains(target) && !anchor?.contains(target)) onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [anchor, onClose]);

  // Caught on the way down, so a panel underneath that also closes on Escape doesn't hear it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      anchor?.focus({ preventScroll: true });
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [anchor, onClose]);

  return createPortal(
    <>
    {!anchor && (
      <motion.div aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }} className="plan-pop-scrim" />
    )}
    <motion.div
      ref={cardRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-labelledby={labelledBy}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.16, ease: EASE }}
      className={cn('plan-pop soft-scroll scroll-fade-overlay', !anchor && 'plan-pop-centered')}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, width: place?.width, maxHeight: `calc(100dvh - ${EDGE + clearBottom}px)`, visibility: place ? 'visible' : 'hidden' }}
    >
      {/* Fades the top edge once the card scrolls (lib/scrollFades.ts); the actions row carries the bottom one. */}
      <div aria-hidden="true" className="scroll-fade-edge" />
      {children}
    </motion.div>
    </>,
    document.body,
  );
}
