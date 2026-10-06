import { useState } from 'react';
import { SUGGESTED_PROMPTS, VISIBLE_PROMPT_COUNT } from '../chat/prompts';

/** The starter prompts under the welcome composer; "Refresh" rotates through the list. */
export function SuggestedPrompts({ onSelect }: { onSelect: (prompt: string) => void }) {
  const [offset, setOffset] = useState(0);
  const visible = Array.from({ length: VISIBLE_PROMPT_COUNT }, (_, index) =>
    SUGGESTED_PROMPTS[(offset + index) % SUGGESTED_PROMPTS.length],
  );

  return (
    <>
      <div className="grid grid-cols-1 gap-[14px] md:grid-cols-3">
        {visible.map((prompt) => (
          <button
            key={prompt.title}
            type="button"
            onClick={() => onSelect(prompt.description)}
            className="rounded-[18px] border border-[#e6e6e6] bg-[#F5F5F5] px-4 pb-[18px] pt-4 text-left transition-colors hover:border-[#d4d4d4]"
          >
            <h2 className="mb-1.5 text-[15px] font-bold text-navy">{prompt.title}</h2>
            <p className="font-serif text-[14px] leading-snug text-[#747474]">{prompt.description}</p>
          </button>
        ))}
      </div>

      <div className="mt-4 flex justify-center">
        <button
          type="button"
          onClick={() => setOffset((current) => current + VISIBLE_PROMPT_COUNT)}
          className="text-[13px] font-bold text-[#1948B4]"
        >
          Refresh prompts
        </button>
      </div>
    </>
  );
}
