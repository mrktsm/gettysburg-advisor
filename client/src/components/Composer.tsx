import { Fragment, useEffect, useId, useRef, type ClipboardEventHandler, type FormEvent } from 'react';
import { ArrowRight, CornerDownRight, Square, X } from 'lucide-react';
import { motion } from 'framer-motion';
import type { CourseRef } from '../types/course';
import { cn } from '../lib/utils';

const MAX_HEIGHT_PX = 200;

type ComposerProps = {
  value: string;
  isStreaming: boolean;
  placeholder?: string;
  /**
   * An example question, shown as "Try '…'" and sent as-is if the student presses send
   * without typing anything. Replaces `placeholder`.
   */
  suggestion?: string;
  /** `hero` is the tall outlined pill on the welcome photo; `docked` sits under the conversation. */
  variant?: 'hero' | 'docked';
  /** A course attached to the next message, shown as a chip above the text. */
  attachment?: CourseRef | null;
  onRemoveAttachment?: () => void;
  /** Changing this puts the cursor in the composer, e.g. after "Ask about it". */
  focusKey?: number;
  /** Disables submission and dims the send button — e.g. a real question is
   * queued waiting on the mount-time profile fetch to settle. */
  busy?: boolean;
  onChange: (value: string) => void;
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>;
  onSubmit: (text: string) => void;
  onStop: () => void;
};

/**
 * The input pill. It is the same element on the welcome screen and in the conversation:
 * the shared `layoutId` is what makes it glide into place when the chat starts.
 */
export function Composer({
  value,
  isStreaming,
  placeholder: plainPlaceholder = 'Ask a question…',
  suggestion,
  variant = 'docked',
  attachment,
  onRemoveAttachment,
  focusKey,
  busy = false,
  onChange,
  onPaste,
  onSubmit,
  onStop,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const exampleId = useId();
  const placeholder = suggestion ? `Try ‘${suggestion}’` : plainPlaceholder;
  const text = value.trim() ? value : (suggestion ?? '');
  const canSubmit = text.trim().length > 0 && !isStreaming && !busy;
  const isHero = variant === 'hero';

  // Grow with the text, up to MAX_HEIGHT_PX.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [value]);

  useEffect(() => {
    if (focusKey) textareaRef.current?.focus();
  }, [focusKey]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit) onSubmit(text);
  };

  return (
    <motion.form
      layoutId="chat-composer"
      // Only the move from the welcome screen to the chat animates its size; a chip appearing
      // or the course panel opening would otherwise squash it mid-animation.
      layoutDependency={variant}
      onSubmit={handleSubmit}
      onClick={() => textareaRef.current?.focus()}
      transition={{ layout: { type: 'spring', stiffness: 230, damping: 26, mass: 0.9 } }}
      className={cn(
        // A hairline and soft lift instead of an outline, the same as the course list; the caret alone shows focus.
        'flex w-full cursor-text items-end gap-2 rounded-[40px] bg-white transition-shadow',
        'shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_2px_6px_rgb(0_0_0/0.04),0_16px_40px_-12px_rgb(0_0_0/0.14)]',
        isHero
          ? // On the welcome photo the ring is a little firmer, so the pill keeps a defined edge.
            // On phones the text gets its own row and the button drops below it.
            // Phone sizes: 32px corners, 14px padding, 40px button.
            'shadow-[0_0_0_1.5px_rgb(34_34_34/0.18),0_2px_6px_rgb(0_0_0/0.04),0_16px_40px_-12px_rgb(0_0_0/0.14)] rounded-[32px] p-[14px] pl-[22px] max-md:flex-col max-md:items-stretch max-md:gap-1 md:rounded-[48px] md:p-[24px] md:pl-[42px]'
          : // Shorter when docked. pl-[30px] is the inset message text lines up with (see Conversation).
            'p-[18px] pl-[30px]',
      )}
    >
      <div className={cn('flex min-w-0 flex-1 flex-col self-center', isHero && 'max-md:self-stretch')}>
        {attachment && (
          <span className="course-chip composer-chip">
            <CornerDownRight aria-hidden="true" />
            <span className="truncate">
              <span className="sr-only">About </span>
              <strong>{attachment.code}</strong> · {attachment.title}
            </span>
            <button
              type="button"
              aria-label={`Don't ask about ${attachment.code}`}
              onClick={(event) => {
                event.stopPropagation();
                onRemoveAttachment?.();
                textareaRef.current?.focus();
              }}
            >
              <X aria-hidden="true" />
            </button>
          </span>
        )}
        <div className="relative flex min-w-0">
          <textarea
            ref={textareaRef}
            aria-label="Message"
            aria-describedby={exampleId}
            rows={1}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onPaste={onPaste}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            className={cn(
              'min-h-12 w-full resize-none border-none bg-transparent py-[9px] font-ui text-[17px] leading-[30px] tracking-[-0.01em] text-gburg-ink outline-none',
              // Docked, it matches the conversation text; the welcome pill stays a size up.
              isHero ? 'max-md:min-h-9 max-md:py-[3px] md:text-[20px]' : 'md:text-[18px]',
            )}
          />

          <span id={exampleId} className="sr-only">
            {placeholder}
          </span>

          {/* Drawn over the empty textarea instead of a native placeholder, so each new example
              can fade in word by word as the photo changes, and never wraps the pill. */}
          {!value && (
            <span
              key={placeholder}
              aria-hidden="true"
              className={cn(
                // Block, not flex, so the spaces between the word spans survive. Padding matches the textarea's.
                'pointer-events-none absolute inset-0 overflow-hidden whitespace-nowrap py-[9px] font-ui text-[17px] leading-[30px] tracking-[-0.01em] text-[#666] [mask-image:linear-gradient(to_right,black_85%,transparent)]',
                isHero ? 'max-md:py-[3px] md:text-[20px]' : 'md:text-[18px]',
              )}
            >
              {placeholder.split(' ').map((word, index) => (
                <Fragment key={index}>
                  {index > 0 && ' '}
                  <span
                    className={cn('inline-block', isHero && 'animate-word-in')}
                    style={isHero ? { animationDelay: `${index * 35}ms` } : undefined}
                  >
                    {word}
                  </span>
                </Fragment>
              ))}
            </span>
          )}
        </div>
      </div>

      {isStreaming ? (
        <button
          type="button"
          aria-label="Stop generating"
          onClick={onStop}
          className={cn(
            'flex shrink-0 items-center justify-center rounded-full bg-gburg-blue text-white transition-colors hover:bg-[#0a3f87]',
            'h-12 w-12',
            isHero && 'max-md:h-10 max-md:w-10 max-md:self-end',
          )}
        >
          <Square className="h-4 w-4 fill-current" />
        </button>
      ) : (
        <button
          type="submit"
          aria-label="Send message"
          disabled={!canSubmit}
          className={cn(
            'flex shrink-0 items-center justify-center rounded-full bg-gburg-blue text-white transition-all duration-300',
            'h-12 w-12',
            isHero && 'max-md:h-10 max-md:w-10 max-md:self-end',
            canSubmit ? 'shadow-md hover:bg-[#0a3f87]' : 'cursor-default',
            // On the welcome pill the button stays solid; docked, it dims until there's text.
            !canSubmit && !isHero && 'bg-gburg-blue/10 text-gburg-blue/40',
            // A queued submission waiting on the profile fetch dims it even on the hero pill.
            busy && 'opacity-50',
          )}
        >
          <ArrowRight className="h-5 w-5" strokeWidth={2.25} />
        </button>
      )}
    </motion.form>
  );
}
