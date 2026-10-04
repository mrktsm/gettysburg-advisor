import { useEffect, useRef, type FormEvent } from 'react';
import { ArrowRight, Square } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';

const MAX_HEIGHT_PX = 200;

type ComposerProps = {
  value: string;
  isStreaming: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
};

/**
 * The input pill. It is the same element on the welcome screen and in the conversation:
 * the shared `layoutId` is what makes it glide into place when the chat starts.
 */
export function Composer({ value, isStreaming, placeholder = 'Ask a question…', onChange, onSubmit, onStop }: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSubmit = value.trim().length > 0 && !isStreaming;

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

  return (
    <motion.form
      layoutId="chat-composer"
      onSubmit={handleSubmit}
      transition={{ layout: { type: 'spring', stiffness: 230, damping: 26, mass: 0.9 } }}
      // pl-6 + the 1px border is the inset that message text lines up with (see Conversation).
      className="flex w-full items-end gap-2 rounded-[2rem] border border-black/10 bg-white p-2 pl-6 shadow-[0_10px_40px_-12px_rgba(4,51,113,0.35)] transition-[border-color,box-shadow] duration-300 focus-within:border-gburg-blue/30"
    >
      <textarea
        ref={textareaRef}
        aria-label="Message"
        placeholder={placeholder}
        rows={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        className="min-h-[52px] flex-1 resize-none border-none bg-transparent py-[11px] font-serif text-[21px] leading-[30px] tracking-[-0.01em] text-gburg-ink outline-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-gburg-gray md:text-[23px]"
      />

      {isStreaming ? (
        <button
          type="button"
          aria-label="Stop generating"
          onClick={onStop}
          className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-gburg-blue text-white transition-colors hover:bg-[#0a3f87]"
        >
          <Square className="h-4 w-4 fill-current" />
        </button>
      ) : (
        <button
          type="submit"
          aria-label="Send message"
          disabled={!canSubmit}
          className={cn(
            'flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full transition-all duration-300',
            canSubmit
              ? 'bg-gburg-blue text-white shadow-md hover:bg-[#0a3f87]'
              : 'cursor-default bg-gburg-blue/10 text-gburg-blue/40',
          )}
        >
          <ArrowRight className="h-5 w-5" strokeWidth={2.25} />
        </button>
      )}
    </motion.form>
  );
}
