import { FileText, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';
import './summary.css';

type SummaryButtonProps = {
  enabled: boolean;
  loading: boolean;
  /** Why the button is inert, shown on hover or focus while it is. */
  hint: string;
  /** A failed summary, shown under the button. */
  error?: string | null;
  onClick: () => void;
};

/** Bottom-left button, aligned with the "My Profile"/"Gettysburg Curriculum"
 * triggers' own left edge. Until enough has been said it stays inert and
 * explains why on hover or focus. */
export function SummaryButton({ enabled, loading, hint, error, onClick }: SummaryButtonProps) {
  return (
    <div className="summary-anchor group summary-no-print">
      {/* aria-disabled rather than disabled, so the tooltip still shows on hover and keyboard focus. */}
      <button
        type="button"
        aria-disabled={!enabled || loading}
        aria-describedby={enabled ? undefined : 'summary-hint'}
        onClick={() => enabled && !loading && onClick()}
        className={cn(
          'flex items-center gap-2 rounded-full border px-4 py-2 font-sans text-[14px] transition-colors',
          enabled && !loading
            ? 'border-gburg-blue bg-gburg-blue text-white hover:bg-gburg-blue/90'
            : 'cursor-not-allowed border-black/10 bg-white text-gburg-gray',
        )}
      >
        {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileText className="size-4" aria-hidden="true" />}
        {loading ? 'Summarizing…' : 'Summarize'}
      </button>
      {!enabled && (
        <span
          id="summary-hint"
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-0 mb-2 w-56 rounded-xl bg-gburg-ink px-3 py-2 font-sans text-[13px] leading-snug text-white opacity-0 shadow-lg transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
        >
          {hint}
        </span>
      )}
      {error && (
        <p role="alert" className="absolute bottom-full left-0 mb-2 w-64 rounded-xl border border-red-200 bg-red-50 px-3 py-2 font-sans text-[13px] text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}
