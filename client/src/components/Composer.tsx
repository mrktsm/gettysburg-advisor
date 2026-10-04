import { Fragment, useEffect, useId, useRef, type FormEvent } from 'react';
import { ArrowRight, Square } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';

const MAX_HEIGHT_PX = 200;

type ComposerProps = {
  value: string;
  isStreaming: boolean;
  placeholder?: string;
  /** `hero` is the tall outlined pill on the welcome photo; `docked` sits under the conversation. */
  variant?: 'hero' | 'docked';
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
};

/**
 * The input pill. It is the same element on the welcome screen and in the conversation:
 * the shared `layoutId` is what makes it glide into place when the chat starts.
 */
export function Composer({
  value,
  isStreaming,
  placeholder = 'Ask a question…',
  variant = 'docked',
  onChange,
  onSubmit,
  onStop,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const exampleId = useId();
  const canSubmit = value.trim().length > 0 && !isStreaming;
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
    if (canSubmit) onSubmit();
  };

  const buttonSize = isHero ? 'h-12 w-12' : 'h-[52px] w-[52px]';

  return (
    <motion.form
      layoutId="chat-composer"
      onSubmit={handleSubmit}
      onClick={() => textareaRef.current?.focus()}
      transition={{ layout: { type: 'spring', stiffness: 230, damping: 26, mass: 0.9 } }}
      className={cn(
        'flex w-full cursor-text items-end gap-2 bg-white transition-[border-color,box-shadow] duration-300',
        isHero
          ? // Same proportions as the america.gov pill: 96px tall, 2px dark outline.
            // On phones the text gets its own row and the button drops below it, as on america.gov.
            'rounded-[40px] border-2 border-gburg-ink p-[22px] pl-7 max-md:flex-col max-md:items-stretch max-md:gap-1 md:rounded-[48px] md:pl-10'
          : // pl-6 + the 1px border is the inset that message text lines up with (see Conversation).
            'rounded-[2rem] border border-black/10 p-2 pl-6 shadow-[0_10px_40px_-12px_rgba(4,51,113,0.35)] focus-within:border-gburg-blue/30',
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
            'w-full resize-none border-none bg-transparent font-serif text-[22px] leading-[30px] tracking-[-0.025em] text-gburg-ink outline-none md:text-[25px]',
            isHero ? 'min-h-12 py-[9px] max-md:min-h-[60px] max-md:py-0' : 'min-h-[52px] py-[11px]',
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
              'pointer-events-none absolute inset-0 overflow-hidden whitespace-nowrap font-serif text-[22px] leading-[30px] tracking-[-0.025em] text-[#555] [mask-image:linear-gradient(to_right,black_85%,transparent)] md:text-[25px]',
              isHero ? 'py-[9px] max-md:whitespace-normal max-md:py-0 max-md:[mask-image:none]' : 'py-[11px]',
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
            buttonSize,
            isHero && 'max-md:self-end',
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
            buttonSize,
            isHero && 'max-md:self-end',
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
