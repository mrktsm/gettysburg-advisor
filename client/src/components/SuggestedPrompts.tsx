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
            className="group rounded-[18px] border border-[#e6e6e6] bg-[#F5F5F5] px-4 pb-[18px] pt-4 text-left transition-[border-color,background-color,box-shadow] duration-200 hover:border-orange hover:bg-[#FBF3EC] hover:shadow-[0_8px_20px_rgba(204,78,0,0.12)] focus-visible:border-orange focus-visible:bg-[#FBF3EC] focus-visible:outline-none"
          >
            <h2 className="mb-1.5 text-[15px] font-bold text-navy transition-colors group-hover:text-orange group-focus-visible:text-orange">{prompt.title}</h2>
            <p className="font-serif text-[14px] leading-snug text-[#747474]">{prompt.description}</p>
          </button>
        ))}
      </div>

      <div className="mt-4 flex justify-center">
        <button
          type="button"
          onClick={() => setOffset((current) => current + VISIBLE_PROMPT_COUNT)}
          className="rounded-md border border-[#1948B4]/30 px-3 py-1.5 text-[13px] font-bold text-[#1948B4] transition-colors hover:border-orange hover:bg-orange hover:text-white focus-visible:border-orange focus-visible:bg-orange focus-visible:text-white focus-visible:outline-none"
        >
          Refresh prompts
        </button>
      </div>
    </>
  );
}
