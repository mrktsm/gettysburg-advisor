import { useEffect, useRef, type FormEvent } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';

const MAX_HEIGHT_PX = 200;

type ComposerProps = {
  value: string;
  isStreaming: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
};

/**
 * The input box. It is the same element on the welcome screen and in the conversation:
 * the shared `layoutId` is what makes it glide into place when the chat starts.
 */
export function Composer({ value, isStreaming, onChange, onSubmit, onStop }: ComposerProps) {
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
      className="w-full max-w-3xl rounded-[1.5rem] border border-slate-200/80 bg-white shadow-sm transition-[border-color,box-shadow] duration-300 focus-within:border-orange/40 focus-within:shadow-[0_4px_18px_rgba(204,78,0,0.10)]"
    >
      <div className="px-5 pb-2 pt-4">
        <textarea
          ref={textareaRef}
          aria-label="Message"
          placeholder="Message..."
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className="min-h-[50px] w-full resize-none border-none bg-transparent text-[15px] leading-relaxed text-slate-700 outline-none placeholder:text-slate-400"
        />
      </div>

      <div className="flex items-center justify-end px-3 pb-2 pt-1">
        {isStreaming ? (
          <button
            type="button"
            aria-label="Stop generating"
            onClick={onStop}
            className="mr-1 flex h-[38px] w-[38px] items-center justify-center rounded-full bg-slate-900 text-white shadow-md transition-colors hover:bg-slate-800"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label="Send message"
            disabled={!canSubmit}
            className={cn(
              'mr-1 flex h-[38px] w-[38px] items-center justify-center rounded-full transition-all duration-300',
              canSubmit
                ? 'bg-orange text-white shadow-md hover:-translate-y-0.5 hover:brightness-95'
                : 'cursor-default bg-slate-200 text-slate-400',
            )}
          >
            <ArrowUp className="h-5 w-5" />
          </button>
        )}
      </div>
    </motion.form>
  );
}
