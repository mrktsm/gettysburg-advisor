import { Fragment, useEffect, useId, useRef, type FormEvent } from 'react';
import { ArrowRight, Square } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';

const MAX_HEIGHT_PX = 200;

type ComposerProps = {
  value: string;
  isStreaming: boolean;
  placeholder?: string;
  /**
   * An example question, shown as "Try '…'" and sent as-is if the student presses send
   * without typing anything, as on america.gov. Replaces `placeholder`.
   */
  suggestion?: string;
  /** `hero` is the tall outlined pill on the welcome photo; `docked` sits under the conversation. */
  variant?: 'hero' | 'docked';
  onChange: (value: string) => void;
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
  onChange,
  onSubmit,
  onStop,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const exampleId = useId();
  const placeholder = suggestion ? `Try ‘${suggestion}’` : plainPlaceholder;
  const text = value.trim() ? value : (suggestion ?? '');
  const canSubmit = text.trim().length > 0 && !isStreaming;
  const isHero = variant === 'hero';

  // Grow with the text, up to MAX_HEIGHT_PX.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [value]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit) onSubmit(text);
  };

  return (
    <motion.form
      layoutId="chat-composer"
      onSubmit={handleSubmit}
      onClick={() => textareaRef.current?.focus()}
      transition={{ layout: { type: 'spring', stiffness: 230, damping: 26, mass: 0.9 } }}
      className={cn(
        // The america.gov pill: 2px dark outline, soft drop shadow, 96px tall on the welcome photo.
        'flex w-full cursor-text items-end gap-2 rounded-[40px] border-2 border-gburg-ink bg-white shadow-[0_10px_20px_rgba(1,14,36,0.08)]',
        isHero
          ? // On phones the text gets its own row and the button drops below it, as on america.gov.
            // Phone sizes are america.gov's: 32px corners, 12px padding, 40px button.
            'rounded-[32px] p-3 pl-5 max-md:flex-col max-md:items-stretch max-md:gap-1 md:rounded-[48px] md:p-[22px] md:pl-10'
          : // Shorter when docked. pl-7 + the 2px border is the inset message text lines up with (see Conversation).
            'p-4 pl-7',
      )}
    >
      <div className={cn('relative flex min-w-0 flex-1 self-center', isHero && 'max-md:self-stretch')}>
        <textarea
          ref={textareaRef}
          aria-label="Message"
          aria-describedby={exampleId}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className={cn(
            'min-h-12 w-full resize-none border-none bg-transparent py-[9px] font-ui text-[17px] leading-[30px] tracking-[-0.01em] text-gburg-ink outline-none md:text-[20px]',
            isHero && 'max-md:min-h-9 max-md:py-[3px]',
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
              'pointer-events-none absolute inset-0 overflow-hidden whitespace-nowrap py-[9px] font-ui text-[17px] leading-[30px] tracking-[-0.01em] text-[#666] [mask-image:linear-gradient(to_right,black_85%,transparent)] md:text-[20px]',
              isHero && 'max-md:py-[3px]',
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
            // On the welcome pill the button stays solid, as on america.gov; docked, it dims until there's text.
            !canSubmit && !isHero && 'bg-gburg-blue/10 text-gburg-blue/40',
          )}
        >
          <ArrowRight className="h-5 w-5" strokeWidth={2.25} />
        </button>
      )}
    </motion.form>
  );
}
