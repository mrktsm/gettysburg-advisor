import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';

const EASE = [0.22, 1, 0.36, 1] as const;
/** The card's widest, and the narrowest it goes to fit beside its anchor before covering it instead. */
const MAX_WIDTH = 400;
const MIN_WIDTH = 320;
const GAP = 12;
const EDGE = 16;

type Props = {
  /** What opened the card: it sits beside this, and Escape returns focus to it. */
  anchor: HTMLElement;
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * A course's details in a card beside what opened it, like a calendar event's. It goes to the
 * anchor's right where there's room, else its left, narrowing to fit, and otherwise over it; it
 * stays inside the window and follows the anchor as things scroll. Focus moves to the element
 * marked `data-autofocus`. A press elsewhere or Escape closes it, and Escape closes only the card,
 * not a panel underneath.
 */
export function CoursePopover({ anchor, labelledBy, onClose, children }: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const position = () => {
      const card = cardRef.current;
      if (!card) return;
      const box = anchor.getBoundingClientRect();
      const viewport = window.innerWidth;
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
      const y = Math.min(Math.max(EDGE, box.top - 8), window.innerHeight - height - EDGE);
      setPlace({ left: x, top: y, width });
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [anchor]);

  // Focus moves in once the card is placed; while it's still hidden for measuring, it can't take focus.
  const placed = place !== null;
  useEffect(() => {
    if (placed) cardRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
  }, [placed]);

  // A press anywhere else closes it; pressing what opened it is left to that control, which toggles.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!cardRef.current?.contains(target) && !anchor.contains(target)) onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [anchor, onClose]);

  // Caught on the way down, so a panel underneath that also closes on Escape doesn't hear it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      anchor.focus({ preventScroll: true });
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [anchor, onClose]);

  return createPortal(
    <motion.div
      ref={cardRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={labelledBy}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.16, ease: EASE }}
      className="plan-pop soft-scroll"
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, width: place?.width, visibility: place ? 'visible' : 'hidden' }}
    >
      {children}
    </motion.div>,
    document.body,
  );
}
