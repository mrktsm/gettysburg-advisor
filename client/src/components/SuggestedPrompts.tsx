import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { SUGGESTED_PROMPTS, VISIBLE_PROMPT_COUNT } from '../chat/prompts';

/** The starter prompts under the welcome composer; "Refresh" rotates through the list. */
export function SuggestedPrompts({ onSelect }: { onSelect: (prompt: string) => void }) {
  const [offset, setOffset] = useState(0);
  const visible = Array.from({ length: VISIBLE_PROMPT_COUNT }, (_, index) =>
    SUGGESTED_PROMPTS[(offset + index) % SUGGESTED_PROMPTS.length],
  );

  return (
    <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {visible.map((prompt) => (
          <button
            key={prompt.title}
            type="button"
            onClick={() => onSelect(prompt.description)}
            className="group rounded-[1.25rem] border border-slate-200 bg-[#f8fafc] p-4 text-left transition-all duration-200 hover:border-slate-300/50 hover:bg-slate-50"
          >
            <h2 className="mb-1.5 text-[13px] font-semibold text-slate-800 transition-colors group-hover:text-slate-900">
              {prompt.title}
            </h2>
            <p className="pr-2 text-[12px] leading-relaxed text-slate-500">{prompt.description}</p>
          </button>
        ))}
      </div>

      <div className="mt-2 flex items-center px-2">
        <button
          type="button"
          onClick={() => setOffset((current) => current + VISIBLE_PROMPT_COUNT)}
          className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-600"
        >
          Refresh prompts <RefreshCw className="h-3 w-3" />
        </button>
      </div>
    </>
  );
}
