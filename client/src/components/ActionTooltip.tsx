import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/utils';

export type TooltipStyle = 'pill' | 'pointer' | 'detail';

let activeTooltip: { id: string; dismiss: () => void } | null = null;

// Whether the last thing the person did was press a key, rather than click or tap. Focus that
// comes from a click, or that a closing panel hands back to its trigger, shouldn't pin a tooltip.
let usingKeyboard = true;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => { usingKeyboard = false; }, true);
  document.addEventListener('keydown', () => { usingKeyboard = true; }, true);
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  description?: string;
  variant?: TooltipStyle;
  side?: 'right';
  ref?: Ref<HTMLButtonElement>;
};

/** A real hover/focus tooltip, portalled so the planner's scrolling panes can't clip it. */
export function ActionTooltip({ label, description, variant = 'pointer', side, ref, children, onFocus, onBlur, onClick, ...props }: Props) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number; arrow: number; side: 'above' | 'below' | 'right' } | null>(null);
  useImperativeHandle(ref, () => buttonRef.current!, []);
  const cancelTimer = () => clearTimeout(timer.current);
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    if (activeTooltip?.id === id) activeTooltip = null;
    setOpen(false);
  }, [id]);
  const show = (delay = 0) => {
    if (activeTooltip?.id !== id) activeTooltip?.dismiss();
    activeTooltip = { id, dismiss: hide };
    cancelTimer();
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const keyboardFocused = () => usingKeyboard && document.activeElement === buttonRef.current;
  const leave = () => {
    cancelTimer();
    if (!keyboardFocused()) timer.current = setTimeout(hide, 100);
  };

  useEffect(() => () => {
    clearTimeout(timer.current);
    if (activeTooltip?.id === id) activeTooltip = null;
  }, [id]);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !tooltipRef.current) return;
    const button = buttonRef.current.getBoundingClientRect();
    const tip = tooltipRef.current.getBoundingClientRect();
    if (side === 'right' && button.right + tip.width + 22 <= window.innerWidth) {
      const center = button.top + button.height / 2;
      const top = Math.max(12, Math.min(center - tip.height / 2, window.innerHeight - tip.height - 12));
      setPlace({ left: button.right + 10, top, arrow: Math.max(10, Math.min(center - top, tip.height - 10)), side: 'right' });
    } else {
      const center = button.left + button.width / 2;
      const left = Math.max(12, Math.min(center - tip.width / 2, window.innerWidth - tip.width - 12));
      const below = button.top < tip.height + 20;
      setPlace({ left, top: below ? button.bottom + 10 : button.top - tip.height - 10, arrow: Math.max(12, Math.min(center - left, tip.width - 12)), side: below ? 'below' : 'above' });
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement === buttonRef.current) event.stopPropagation();
      hide();
    };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open, label, description, variant, side, hide]);

  return (
    <>
      <button
        {...props}
        ref={buttonRef}
        type={props.type ?? 'button'}
        aria-describedby={open ? [props['aria-describedby'], id].filter(Boolean).join(' ') : props['aria-describedby']}
        onPointerEnter={(event) => { if (event.pointerType !== 'touch') show(180); }}
        onPointerLeave={leave}
        onFocus={(event) => { if (usingKeyboard) show(); onFocus?.(event); }}
        onBlur={(event) => { hide(); onBlur?.(event); }}
        onClick={(event) => { hide(); onClick?.(event); }}
      >{children}</button>
      {open && createPortal(
        <div
          ref={tooltipRef}
          id={id}
          role="tooltip"
          className={cn('action-tooltip', `action-tooltip-${variant}`, place?.side === 'below' && 'action-tooltip-below', place?.side === 'right' && 'action-tooltip-right')}
          style={{ left: place?.left, top: place?.top, visibility: place ? 'visible' : 'hidden', '--tooltip-arrow': `${place?.arrow ?? 16}px` } as CSSProperties}
          onPointerEnter={cancelTimer}
          onPointerLeave={leave}
        >
          <span>{label}</span>
          {variant === 'detail' && description && <small>{description}</small>}
        </div>, document.body,
      )}
    </>
  );
}
