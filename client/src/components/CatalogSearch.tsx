import { useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../lib/utils';

/**
 * How long a blur waits before closing the suggestion list, so a click on a
 * suggestion row (which blurs the input first) still registers.
 */
const BLUR_CLOSE_MS = 120;

/** Hard cap on rendered suggestion rows — a department's course list can run
 * into the hundreds (e.g. FYS), far past anything this component rendered
 * before courses (46-90 rows), so the list is always capped regardless of
 * how many match, with a "type more to narrow" hint when truncated. */
const MAX_VISIBLE_OPTIONS = 50;

/** How tall the suggestion list grows before it scrolls instead of pushing
 * the rest of the board down — matches `DepartmentDropdown`'s own cap. */
const MAX_LIST_HEIGHT = 'max-h-64';

/** Strips everything but letters and digits, so "cs111" matches "CS 111 —
 * Data Structures" the same as "cs 111" does — a course code's internal
 * space (or a program name's) isn't something a student reliably types. */
function condensed(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** A browsable/searchable option. `id` is the real key (what selection and
 * dedupe match against); `label` is only what's shown. Two options can share
 * a `label` (e.g. two courses with coincidentally identical titles) and
 * still be distinct, independently selectable entries. */
export type CatalogOption = { id: string; label: string };

type CatalogSearchProps<T> = {
  /** Accessible name for the search input, e.g. "Search interests". */
  label: string;
  placeholder: string;
  /** The full browsable catalog; focusing with an empty query shows every
   * one of these not already picked (unless `alwaysBrowsable` is false). */
  options: CatalogOption[];
  /** True while `options` is still being fetched — shows "Loading…" instead
   * of a premature "No matching option found". */
  loading?: boolean;
  /** Currently selected items, rendered as removable pills above the box. */
  items: T[];
  /** The stable key a selected item matches an option by — never `label`. */
  getId: (item: T) => string;
  getName: (item: T) => string;
  onAdd: (option: CatalogOption) => void;
  onRemove: (item: T) => void;
  /** Extra content inside a pill, e.g. majors/minors' declared/intended toggle. */
  renderPillExtra?: (item: T) => ReactNode;
  /** Interests allow a free-typed entry not in the catalog; majors/minors don't. */
  allowCustom?: boolean;
  /** Shown instead of pills when nothing is picked yet, e.g. "Undecided". */
  emptyPlaceholder?: string;
  /** False means an empty query shows no suggestions at all, instead of
   * browsing every option — used when the full catalog is too large to
   * dump unfiltered (courses) until something else (a department) unlocks
   * browsing, or enough has been typed (see `minChars`). Defaults to true,
   * matching every existing instance's behavior. */
  alwaysBrowsable?: boolean;
  /** Minimum characters typed before suggestions show, when `alwaysBrowsable`
   * is false. Ignored once `alwaysBrowsable` is true. */
  minChars?: number;
  /** Shown in place of the suggestion list while `alwaysBrowsable` is false
   * and neither it nor `minChars` has been satisfied yet — distinct from "No
   * matching option found", so a real option never looks absent just because
   * the gate isn't open. Defaults to a generic message built from `minChars`. */
  lockedMessage?: string;
  /** Extra control rendered beside the search box, in the same row (e.g. a
   * department filter for courses) — sits to its left, outside the search
   * box's own bordered pill, so it's a sibling control, not part of the
   * query. Omitted entirely by any instance that doesn't pass it. */
  beforeBox?: ReactNode;
  /** Opens the suggestion list above the input instead of below — for an
   * instance sitting low enough on the page that a downward list would run
   * off-screen (e.g. the Courses field, last in a long scrollable form). */
  dropUp?: boolean;
  /** Lays the pills out in a fixed-column grid, all the same width, instead
   * of the default content-sized `flex-wrap` — e.g. the Courses field shows
   * 2 per line on the wide intake board, 1 per line in the narrower My
   * Profile panel. Omitted (the default) keeps every other field's existing
   * auto-width wrapping behavior unchanged. */
  pillColumns?: 1 | 2;
  /** Where the selected-item pills render relative to the search box.
   * Defaults to `'above'`, matching every existing instance's behavior. */
  pillsPosition?: 'above' | 'below';
  /** Font size for the search input and its suggestion rows — the My
   * Profile panel runs one px smaller than the Intake Board. Defaults to
   * 16, matching every existing instance's behavior. */
  inputTextSize?: 15 | 16;
};

/**
 * The shared catalog-search pattern: a persistent search box with a live
 * type-ahead suggestion list, and selections shown as removable pills above
 * it. Focusing the box with no query browses the full option list (unless
 * `alwaysBrowsable` is false).
 */
export function CatalogSearch<T>({
  label,
  placeholder,
  options,
  loading = false,
  items,
  getId,
  getName,
  onAdd,
  onRemove,
  renderPillExtra,
  allowCustom = false,
  emptyPlaceholder,
  alwaysBrowsable = true,
  minChars = 0,
  lockedMessage,
  beforeBox,
  dropUp = false,
  pillColumns,
  pillsPosition = 'above',
  inputTextSize = 16,
}: CatalogSearchProps<T>) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  // Which suggestion row (0-indexed across `visible`, then the custom-add
  // row if present) the keyboard is currently on — Enter picks this one.
  // Reset to 0 whenever the query/options change, so it never points at a
  // row that's since scrolled out of the list.
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set right before `add()` refocuses the input, so the resulting focus
  // event (indistinguishable from a real user click/tab into the box)
  // doesn't immediately reopen the list `add()` just closed — consumed by
  // the very next focus, so a genuine later focus still opens it as usual.
  const suppressReopenRef = useRef(false);

  const selectedIds = new Set(items.map((item) => getId(item).toLowerCase()));
  const trimmed = query.trim();
  const canShow = alwaysBrowsable || trimmed.length >= minChars;
  const matched = canShow
    ? options.filter(
        (option) =>
          !selectedIds.has(option.id.toLowerCase()) &&
          (!trimmed ||
            option.label.toLowerCase().includes(trimmed.toLowerCase()) ||
            condensed(option.label).includes(condensed(trimmed))),
      )
    : [];
  const visible = matched.slice(0, MAX_VISIBLE_OPTIONS);
  const truncated = matched.length > MAX_VISIBLE_OPTIONS;
  const hasExactMatch = options.some((option) => option.label.toLowerCase() === trimmed.toLowerCase());
  const showCustomRow =
    canShow && allowCustom && trimmed.length > 0 && !hasExactMatch && !selectedIds.has(trimmed.toLowerCase());
  const rowCount = visible.length + (showCustomRow ? 1 : 0);

  const add = (option: CatalogOption) => {
    onAdd(option);
    setQuery('');
    setHighlightedIndex(0);
    setOpen(false);
    suppressReopenRef.current = true;
    inputRef.current?.focus();
  };

  const handleEnter = () => {
    // No option is visually highlighted when the query is empty — pressing
    // Enter out of habit must not silently add one.
    if (!trimmed) return;
    if (highlightedIndex < visible.length) {
      add(visible[highlightedIndex]);
      return;
    }
    if (showCustomRow) add({ id: trimmed, label: trimmed });
  };

  const moveHighlight = (delta: 1 | -1) => {
    if (rowCount === 0) return;
    setOpen(true);
    setHighlightedIndex((current) => Math.min(Math.max(current + delta, 0), rowCount - 1));
  };

  const closeSoon = () => {
    closeTimer.current = setTimeout(() => setOpen(false), BLUR_CLOSE_MS);
  };
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  const pillsMarginClassName = pillsPosition === 'below' ? 'mt-3' : 'mb-3';

  const pillsBlock =
    items.length > 0 ? (
      <div
        className={cn(
          pillsMarginClassName,
          'gap-2',
          pillColumns === 2 ? 'grid grid-cols-2' : pillColumns === 1 ? 'grid grid-cols-1' : 'flex flex-wrap',
        )}
      >
        {items.map((item, index) => (
          <span
            key={`${getId(item)}-${index}`}
            className={cn(
              'items-center gap-2 rounded-full bg-gburg-blue py-1.5 pl-4 pr-1.5 font-ui text-[15px] text-white',
              pillColumns ? 'flex w-full' : 'inline-flex',
            )}
          >
            {getName(item)}
            {renderPillExtra?.(item)}
            <button
              type="button"
              aria-label={`Remove ${getName(item)}`}
              onClick={() => onRemove(item)}
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white',
                pillColumns && 'ml-auto',
              )}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
      </div>
    ) : (
      emptyPlaceholder && <p className={cn(pillsMarginClassName, 'font-ui text-[15px] text-gburg-gray')}>{emptyPlaceholder}</p>
    );

  return (
    <div>
      {pillsPosition === 'above' && pillsBlock}

      <div className="flex items-center gap-2">
        {beforeBox}
        <div className="relative min-w-0 flex-1">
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
              setHighlightedIndex(0);
            }}
            onFocus={() => {
              cancelClose();
              if (suppressReopenRef.current) {
                suppressReopenRef.current = false;
                return;
              }
              setOpen(true);
            }}
            onBlur={closeSoon}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                moveHighlight(1);
                return;
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                moveHighlight(-1);
                return;
              }
              if (event.key !== 'Enter') return;
              event.preventDefault();
              handleEnter();
            }}
            className={cn(
              'min-w-0 flex-1 border-none bg-transparent font-ui text-gburg-ink outline-none placeholder:text-gburg-gray',
              inputTextSize === 15 ? 'text-[15px]' : 'text-[16px]',
            )}
          />
        </div>

        {open && (
          <div
            // onMouseDown (not onClick) fires before the input's onBlur, so a
            // row click registers before the blur-close timer hides the list.
            onMouseDown={(event) => event.preventDefault()}
            className={cn(
              'absolute z-10 w-full overflow-y-auto rounded-2xl border border-black/[0.08] bg-white shadow-[0_8px_24px_rgb(1_14_36/0.08)]',
              MAX_LIST_HEIGHT,
              dropUp ? 'bottom-full mb-2' : 'mt-2',
            )}
          >
            {loading ? (
              <div className="px-4 py-3 font-ui text-[15px] text-gburg-gray">Loading…</div>
            ) : !canShow ? (
              <div className="px-4 py-3 font-ui text-[15px] text-gburg-gray">
                {lockedMessage ?? `Type ${minChars}+ characters to see suggestions.`}
              </div>
            ) : (
              <>
                {visible.length === 0 && !showCustomRow && (
                  <div className="px-4 py-3 font-ui text-[15px] text-gburg-gray">No matching option found</div>
                )}
                {visible.map((option, index) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => add(option)}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    className={cn(
                      'block w-full px-4 py-2.5 text-left font-ui text-gburg-ink hover:bg-gburg-sand',
                      inputTextSize === 15 ? 'text-[15px]' : 'text-[16px]',
                      // The row Enter (or ArrowDown/ArrowUp) would pick, so it's never a silent, invisible choice.
                      index === highlightedIndex && 'bg-gburg-sand',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
                {showCustomRow && (
                  <button
                    type="button"
                    onClick={() => add({ id: trimmed, label: trimmed })}
                    onMouseEnter={() => setHighlightedIndex(visible.length)}
                    className={cn(
                      'block w-full px-4 py-2.5 text-left font-ui text-[15px] italic text-gburg-gray hover:bg-gburg-sand',
                      highlightedIndex === visible.length && 'bg-gburg-sand',
                    )}
                  >
                    Add “{trimmed}” as a custom interest
                  </button>
                )}
                {truncated && (
                  <div className="border-t border-black/[0.08] px-4 py-2 font-ui text-[13px] text-gburg-gray">
                    Showing first {MAX_VISIBLE_OPTIONS} of {matched.length} — type more to narrow
                  </div>
                )}
              </>
            )}
          </div>
        )}
        </div>
      </div>

      {pillsPosition === 'below' && pillsBlock}
    </div>
  );
}
