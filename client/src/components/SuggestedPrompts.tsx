import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { SUGGESTED_PROMPTS, VISIBLE_PROMPT_COUNT } from '../chat/prompts';

type SuggestedPromptsProps = {
  onSelect: (prompt: string) => void;
  /** Called with a prompt while it is hovered or focused, and with null when it no longer is. */
  onPreview: (prompt: string | null) => void;
};

/** Starter prompts as frosted chips over the campus photo; "More" rotates through the list. */
export function SuggestedPrompts({ onSelect, onPreview }: SuggestedPromptsProps) {
  const [offset, setOffset] = useState(0);
  const visible = Array.from({ length: VISIBLE_PROMPT_COUNT }, (_, index) =>
    SUGGESTED_PROMPTS[(offset + index) % SUGGESTED_PROMPTS.length],
  );

  return (
    <div className="flex items-end gap-2">
      {/* Scrolls sideways on phones instead of stacking over the photo. */}
      <div className="-mx-1 flex min-w-0 flex-1 snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] md:grid md:grid-cols-3 md:overflow-visible">
        {visible.map((prompt) => (
          <button
            key={prompt.title}
            type="button"
            onClick={() => onSelect(prompt.description)}
            onMouseEnter={() => onPreview(prompt.description)}
            onMouseLeave={() => onPreview(null)}
            onFocus={() => onPreview(prompt.description)}
            onBlur={() => onPreview(null)}
            className="w-[15rem] shrink-0 snap-start rounded-[1.25rem] border border-white/40 bg-white/80 p-4 text-left backdrop-blur-md transition-colors duration-200 hover:bg-white md:w-auto"
          >
            <h2 className="mb-1 font-sans text-[14px] tracking-[-0.02em] text-gburg-blue">{prompt.title}</h2>
            <p className="font-serif text-[17px] leading-[1.25] text-gburg-ink">{prompt.description}</p>
          </button>
        ))}
      </div>

      <button
        type="button"
        aria-label="Show more prompts"
        title="More prompts"
        onClick={() => setOffset((current) => current + VISIBLE_PROMPT_COUNT)}
        className="mb-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/20 text-white backdrop-blur-md transition-colors hover:bg-white/35"
      >
        <RefreshCw className="h-4 w-4" />
      </button>
    </div>
  );
}
