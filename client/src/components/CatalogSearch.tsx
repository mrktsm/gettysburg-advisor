import { useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../lib/utils';

/**
 * How long a blur waits before closing the suggestion list, so a click on a
 * suggestion row (which blurs the input first) still registers.
 */
const BLUR_CLOSE_MS = 120;

type CatalogSearchProps<T> = {
  /** Accessible name for the search input, e.g. "Search interests". */
  label: string;
  placeholder: string;
  /** The full browsable catalog (names); focusing with an empty query shows
   * every one of these not already picked. */
  options: string[];
  /** True while `options` is still being fetched — shows "Loading…" instead
   * of a premature "No matching option found". */
  loading?: boolean;
  /** Currently selected items, rendered as removable pills above the box. */
  items: T[];
  getName: (item: T) => string;
  onAdd: (name: string) => void;
  onRemove: (item: T) => void;
  /** Extra content inside a pill, e.g. majors/minors' declared/intended toggle. */
  renderPillExtra?: (item: T) => ReactNode;
  /** Interests allow a free-typed entry not in the catalog; majors/minors don't. */
  allowCustom?: boolean;
  /** Shown instead of pills when nothing is picked yet, e.g. "Undecided". */
  emptyPlaceholder?: string;
};

/**
 * The shared catalog-search pattern: a persistent search box with a live
 * type-ahead suggestion list, and selections shown as removable pills above
 * it. Focusing the box with no query browses the full option list.
 */
export function CatalogSearch<T>({
  label,
  placeholder,
  options,
  loading = false,
  items,
  getName,
  onAdd,
  onRemove,
  renderPillExtra,
  allowCustom = false,
  emptyPlaceholder,
}: CatalogSearchProps<T>) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedNames = new Set(items.map(getName).map((name) => name.toLowerCase()));
  const trimmed = query.trim();
  const visible = options.filter(
    (name) => !selectedNames.has(name.toLowerCase()) && (!trimmed || name.toLowerCase().includes(trimmed.toLowerCase())),
  );
  const hasExactMatch = options.some((name) => name.toLowerCase() === trimmed.toLowerCase());
  const showCustomRow = allowCustom && trimmed.length > 0 && !hasExactMatch && !selectedNames.has(trimmed.toLowerCase());

  const add = (name: string) => {
    onAdd(name);
    setQuery('');
    inputRef.current?.focus();
  };

  const handleEnter = () => {
    // No option is visually highlighted when the query is empty — pressing
    // Enter out of habit must not silently add one.
    if (!trimmed) return;
    if (visible.length > 0) {
      add(visible[0]);
      return;
    }
    if (showCustomRow) add(trimmed);
  };

  const closeSoon = () => {
    closeTimer.current = setTimeout(() => setOpen(false), BLUR_CLOSE_MS);
  };
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  return (
    <div>
      {items.length > 0 ? (
        <div className="mb-3 flex flex-wrap gap-2">
          {items.map((item, index) => (
            <span
              key={`${getName(item)}-${index}`}
              className="inline-flex items-center gap-2 rounded-full bg-gburg-blue py-1.5 pl-4 pr-1.5 font-ui text-[15px] text-white"
            >
              {getName(item)}
              {renderPillExtra?.(item)}
              <button
                type="button"
                aria-label={`Remove ${getName(item)}`}
                onClick={() => onRemove(item)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        emptyPlaceholder && <p className="mb-3 font-ui text-[15px] text-gburg-gray">{emptyPlaceholder}</p>
      )}

      <div className="relative">
        <div className="flex items-center gap-2 rounded-2xl border-[1.5px] border-gburg-blue bg-white px-4 py-2.5">
          <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-gburg-gray" />
          <input
            ref={inputRef}
            type="text"
            aria-label={label}
            placeholder={placeholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              cancelClose();
              setOpen(true);
            }}
            onBlur={closeSoon}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              handleEnter();
            }}
            className="min-w-0 flex-1 border-none bg-transparent font-ui text-[16px] text-gburg-ink outline-none placeholder:text-gburg-gray"
          />
        </div>

        {open && (
          <div
            // onMouseDown (not onClick) fires before the input's onBlur, so a
            // row click registers before the blur-close timer hides the list.
            onMouseDown={(event) => event.preventDefault()}
            className="absolute z-10 mt-2 w-full overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-[0_8px_24px_rgb(1_14_36/0.08)]"
          >
            {loading ? (
              <div className="px-4 py-3 font-ui text-[15px] text-gburg-gray">Loading…</div>
            ) : (
              <>
                {visible.length === 0 && !showCustomRow && (
                  <div className="px-4 py-3 font-ui text-[15px] text-gburg-gray">No matching option found</div>
                )}
                {visible.map((name, index) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => add(name)}
                    className={cn(
                      'block w-full px-4 py-2.5 text-left font-ui text-[16px] text-gburg-ink hover:bg-gburg-sand',
                      // The row Enter would add, so it's never a silent, invisible pick.
                      index === 0 && trimmed && 'bg-gburg-sand',
                    )}
                  >
                    {name}
                  </button>
                ))}
                {showCustomRow && (
                  <button
                    type="button"
                    onClick={() => add(trimmed)}
                    className={cn(
                      'block w-full px-4 py-2.5 text-left font-ui text-[15px] italic text-gburg-gray hover:bg-gburg-sand',
                      visible.length === 0 && 'bg-gburg-sand',
                    )}
                  >
                    Add “{trimmed}” as a custom interest
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
