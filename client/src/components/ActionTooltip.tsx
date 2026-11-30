import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/utils';

export type TooltipStyle = 'pill' | 'pointer' | 'detail';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  description?: string;
  variant?: TooltipStyle;
};

/** A real hover/focus tooltip, portalled so the planner's scrolling panes can't clip it. */
export function ActionTooltip({ label, description, variant = 'pointer', children, onFocus, onBlur, onClick, ...props }: Props) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number; arrow: number; below: boolean } | null>(null);
  const cancelTimer = () => clearTimeout(timer.current);
  const hide = () => {
    cancelTimer();
    setOpen(false);
  };
  const show = (delay = 0) => {
    cancelTimer();
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const leave = () => {
    cancelTimer();
    if (document.activeElement !== buttonRef.current) timer.current = setTimeout(() => setOpen(false), 100);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !tooltipRef.current) return;
    const button = buttonRef.current.getBoundingClientRect();
    const tip = tooltipRef.current.getBoundingClientRect();
    const center = button.left + button.width / 2;
    const left = Math.max(12, Math.min(center - tip.width / 2, window.innerWidth - tip.width - 12));
    const below = button.top < tip.height + 20;
    setPlace({ left, top: below ? button.bottom + 10 : button.top - tip.height - 10, arrow: Math.max(12, Math.min(center - left, tip.width - 12)), below });
    const dismiss = () => setOpen(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open, label, description, variant]);

  return (
    <>
      <button
        {...props}
        ref={buttonRef}
        type={props.type ?? 'button'}
        aria-describedby={open ? [props['aria-describedby'], id].filter(Boolean).join(' ') : props['aria-describedby']}
        onPointerEnter={(event) => { if (event.pointerType !== 'touch') show(180); }}
        onPointerLeave={leave}
        onFocus={(event) => { show(); onFocus?.(event); }}
        onBlur={(event) => { hide(); onBlur?.(event); }}
        onClick={(event) => { hide(); onClick?.(event); }}
      >{children}</button>
      {open && createPortal(
        <div
          ref={tooltipRef}
          id={id}
          role="tooltip"
          className={cn('action-tooltip', `action-tooltip-${variant}`, place?.below && 'action-tooltip-below')}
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
