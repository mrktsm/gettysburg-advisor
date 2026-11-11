import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';
import { CatalogSearch, type CatalogOption } from './CatalogSearch';
import type { Catalogs, CourseSelection, CourseStatus, ProgramSelection, ProgramStatus } from '../session/intake';

/**
 * `IntakeBoard`'s four field sections, extracted so the new `ProfilePanel`
 * (spec-1-4) composes the same `CatalogSearch` wiring, declared/intended and
 * completed/current toggles, department filter, and dedupe-on-add logic —
 * not a duplicate of it. Presentation-agnostic: every piece of state and its
 * setter is a prop, never re-fetched or re-derived per host.
 */

/** Not yet enrolled — hasn't started classes, so there's nothing to mark
 * "completed"/"current" and no major/minor is actually declared yet, only
 * intended (see `CoursesField`/`MajorsMinorsField` below, which both key
 * off this exact label). */
export const INCOMING_STUDENT_CLASS_YEAR = 'Incoming Student';

const CLASS_YEARS: { label: string; selectable: boolean }[] = [
  { label: INCOMING_STUDENT_CLASS_YEAR, selectable: true },
  { label: 'First-year', selectable: true },
  { label: 'Sophomore', selectable: true },
  { label: 'Junior', selectable: false },
  { label: 'Senior', selectable: false },
];

/** Minimum typed characters before the course field shows suggestions when
 * no department is selected — the course catalog (2260 rows) is 25x any
 * other catalog this component has handled, so it never browses-all on an
 * empty-query focus the way majors/minors/interests do. */
const COURSE_SEARCH_MIN_CHARS = 3;

const courseOptionId = (courseId: string, code: string) => `${courseId}::${code}`;

/** How long a blur waits before closing, so a click on an option (which
 * blurs the trigger first) still registers — same pattern as
 * `CatalogSearch`'s own suggestion list. */
const DEPARTMENT_BLUR_CLOSE_MS = 120;

type DepartmentDropdownProps = {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  disabled?: boolean;
};

/** Hard cap on rendered rows — matches `CatalogSearch`'s own
 * `MAX_VISIBLE_OPTIONS` convention, though the real department list (~65
 * subject codes) never gets close to it. */
const MAX_VISIBLE_DEPARTMENTS = 50;

/** A type-to-filter combobox, not a plain click-to-open list and not a
 * native `<select>` — a native select's open direction is the browser's
 * own call based on viewport space, and this field sits low enough in a
 * long scrollable form that browsers reliably flip it upward, which reads
 * as inconsistent next to the rest of the board. This one is a positioned
 * `<div>` under our own CSS, so it always opens downward, never upward,
 * regardless of where it sits — and, since the department list runs into
 * the dozens, typing narrows it instead of only scrolling through it. */
function DepartmentDropdown({ value, onChange, options, disabled }: DepartmentDropdownProps) {
  const [open, setOpen] = useState(false);
  // What's been typed since the input was last focused — cleared on every
  // focus so the full list is always browsable from a fresh click, not
  // pre-filtered to whatever was typed last time. Shown in the input only
  // while `open`; closed, the input shows the committed `value` instead
  // (see the `value={...}` prop below), so a blur without picking anything
  // reverts to the last real selection rather than leaving stray text.
  const [query, setQuery] = useState('');
  // Which row (0 = "All departments…", 1..n = `visible[0..n-1]`) the
  // keyboard is currently on — Enter picks this one, same pattern as
  // `CatalogSearch`'s own `highlightedIndex`. Reset whenever the query (and
  // so the row list) changes, so it never points at a row that's since
  // scrolled out of the list.
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const closeSoon = () => {
    closeTimer.current = setTimeout(() => setOpen(false), DEPARTMENT_BLUR_CLOSE_MS);
  };
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  const pick = (next: string) => {
    onChange(next);
    setQuery('');
    setHighlightedIndex(0);
    setOpen(false);
    inputRef.current?.blur();
  };

  const trimmed = query.trim().toLowerCase();
  const matched = trimmed ? options.filter((code) => code.toLowerCase().includes(trimmed)) : options;
  const visible = matched.slice(0, MAX_VISIBLE_DEPARTMENTS);
  const truncated = matched.length > MAX_VISIBLE_DEPARTMENTS;
  // Row 0 is always "All departments…"; rows 1..n are `visible`.
  const rowCount = 1 + visible.length;

  const moveHighlight = (delta: 1 | -1) => {
    setOpen(true);
    setHighlightedIndex((current) => Math.min(Math.max(current + delta, 0), rowCount - 1));
  };

  const handleEnter = () => {
    if (highlightedIndex === 0) {
      pick('');
      return;
    }
    const option = visible[highlightedIndex - 1];
    if (option) pick(option);
  };

  return (
    <div className="relative shrink-0">
      <div className="flex items-center gap-1.5 rounded-2xl border-[1.5px] border-gburg-blue bg-white px-4 py-2.5">
        <input
          ref={inputRef}
          type="text"
          aria-label="Department"
          aria-haspopup="listbox"
          aria-expanded={open}
          disabled={disabled}
          placeholder="All departments…"
          value={open ? query : value}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlightedIndex(0);
            setOpen(true);
          }}
          onFocus={() => {
            cancelClose();
            setQuery('');
            setHighlightedIndex(0);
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
            if (event.key === 'Enter') {
              event.preventDefault();
              handleEnter();
              return;
            }
            if (event.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          className="w-28 border-none bg-transparent font-ui text-[15px] text-gburg-ink outline-none placeholder:text-gburg-ink disabled:opacity-50"
        />
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-gburg-gray" />
      </div>
      {open && (
        <div
          // onMouseDown (not onClick) fires before the input's onBlur, so a
          // row click registers before the blur-close timer hides the list.
          onMouseDown={(event) => event.preventDefault()}
          role="listbox"
          aria-label="Department"
          className="absolute left-0 top-full z-10 mt-2 max-h-64 w-52 overflow-y-auto rounded-2xl border border-black/[0.08] bg-white shadow-[0_8px_24px_rgb(1_14_36/0.08)]"
        >
          <button
            type="button"
            role="option"
            aria-selected={value === ''}
            onClick={() => pick('')}
            onMouseEnter={() => setHighlightedIndex(0)}
            className={cn(
              'block w-full px-4 py-2.5 text-left font-ui text-[15px] text-gburg-ink hover:bg-gburg-sand',
              (value === '' || highlightedIndex === 0) && 'bg-gburg-sand',
            )}
          >
            All departments…
          </button>
          {visible.length === 0 && (
            <div className="px-4 py-2.5 font-ui text-[15px] text-gburg-gray">No matching department</div>
          )}
          {visible.map((code, index) => (
            <button
              key={code}
              type="button"
              role="option"
              aria-selected={value === code}
              onClick={() => pick(code)}
              onMouseEnter={() => setHighlightedIndex(index + 1)}
              className={cn(
                'block w-full px-4 py-2.5 text-left font-ui text-[15px] text-gburg-ink hover:bg-gburg-sand',
                (value === code || highlightedIndex === index + 1) && 'bg-gburg-sand',
              )}
            >
              {code}
            </button>
          ))}
          {truncated && (
            <div className="border-t border-black/[0.08] px-4 py-2 font-ui text-[13px] text-gburg-gray">
              Showing first {MAX_VISIBLE_DEPARTMENTS} of {matched.length} — type more to narrow
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type ClassYearFieldProps = {
  classYear: string | null;
  onSelect: (year: string) => void;
};

/** Class year. The only mandatory field server-side; a host that gates
 * submission on it (e.g. `IntakeBoard`'s disabled Continue button) does so
 * itself — this component only renders the picker. */
export function ClassYearField({ classYear, onSelect }: ClassYearFieldProps) {
  return (
    <div className="mb-9">
      <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
        What is your class year?
      </h2>
      <p className="mb-4 font-ui text-[13px] text-gburg-gray">Required — every other field below can be left blank.</p>
      <div role="radiogroup" aria-label="Class year" className="flex flex-wrap gap-2.5">
        {CLASS_YEARS.map(({ label, selectable }) => {
          const selected = classYear === label;
          return (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={!selectable || undefined}
              disabled={!selectable}
              onClick={() => selectable && onSelect(label)}
              className={cn(
                'rounded-full border-[1.5px] px-5 py-2.5 font-ui text-[16px] leading-tight',
                selectable
                  ? selected
                    ? 'border-gburg-blue bg-gburg-blue font-medium text-white'
                    : 'border-gburg-blue bg-white text-gburg-blue'
                  : 'cursor-not-allowed border-gburg-gray/50 bg-white text-gburg-gray opacity-40',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type ListSetter = Dispatch<SetStateAction<ProgramSelection[]>>;

function renderStatusDropdown(setList: ListSetter, forceIntended: boolean) {
  return (item: ProgramSelection) => (
    <select
      value={item.status}
      disabled={forceIntended}
      onChange={(event) =>
        setList((current) =>
          current.map((entry) =>
            entry.program === item.program ? { ...entry, status: event.target.value as ProgramStatus } : entry,
          ),
        )
      }
      aria-label={`${item.program} status`}
      className="rounded-full border-none bg-white/15 py-0.5 pl-2 pr-5 font-ui text-[11px] font-medium uppercase tracking-wide text-white outline-none hover:bg-white/25 disabled:opacity-80"
    >
      <option value="intended" className="text-gburg-ink">Intended</option>
      <option value="declared" className="text-gburg-ink">Declared</option>
    </select>
  );
}

type MajorsMinorsFieldProps = {
  catalogs: Catalogs | null;
  majors: ProgramSelection[];
  setMajors: ListSetter;
  minors: ProgramSelection[];
  setMinors: ListSetter;
  /** Not yet enrolled (`INCOMING_STUDENT_CLASS_YEAR`) — nothing can be
   * "declared" yet, so every pick is forced to "intended" and its dropdown
   * locked rather than merely defaulted, so it can't drift out of sync
   * with the class year while that's still the answer. */
  classYear?: string | null;
};

/** Majors/minors: each its own `CatalogSearch` over the program catalog.
 * Every new pick defaults to "declared"; its pill's dropdown toggles
 * "intended" — unless `classYear` is `INCOMING_STUDENT_CLASS_YEAR`, where
 * every pick is "intended" and stays that way. Dedupes on add by program name. */
export function MajorsMinorsField({ catalogs, majors, setMajors, minors, setMinors, classYear }: MajorsMinorsFieldProps) {
  const forceIntended = classYear === INCOMING_STUDENT_CLASS_YEAR;
  const defaultStatus: ProgramStatus = forceIntended ? 'intended' : 'declared';
  return (
    <div className="mb-9">
      <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
        What is your intended or declared major/minor?
      </h2>
      <p className="mb-4 font-ui text-[13px] text-gburg-gray">
        {forceIntended
          ? 'Search and add any that apply — every pick counts as "intended" until you\'ve enrolled.'
          : 'Search and add any that apply. Each new pick defaults to “declared”; use its dropdown to mark “intended”.'}
      </p>
      <div className="mb-6">
        <p className="mb-2 font-ui text-[13px] font-medium text-gburg-gray">Majors</p>
        <CatalogSearch
          label="Search majors"
          placeholder="Search majors…"
          options={(catalogs?.majors ?? []).map((name) => ({ id: name, label: name }))}
          loading={catalogs === null}
          items={majors}
          getId={(item) => item.program}
          getName={(item) => item.program}
          onAdd={(option) =>
            setMajors((current) =>
              current.some((entry) => entry.program === option.id) ? current : [...current, { program: option.id, status: defaultStatus }],
            )
          }
          onRemove={(item) => setMajors((current) => current.filter((entry) => entry.program !== item.program))}
          renderPillExtra={renderStatusDropdown(setMajors, forceIntended)}
          emptyPlaceholder="Undecided — search to add a major"
        />
      </div>
      <div>
        <p className="mb-2 font-ui text-[13px] font-medium text-gburg-gray">Minors</p>
        <CatalogSearch
          label="Search minors"
          placeholder="Search minors…"
          options={(catalogs?.minors ?? []).map((name) => ({ id: name, label: name }))}
          loading={catalogs === null}
          items={minors}
          getId={(item) => item.program}
          getName={(item) => item.program}
          onAdd={(option) =>
            setMinors((current) =>
              current.some((entry) => entry.program === option.id) ? current : [...current, { program: option.id, status: defaultStatus }],
            )
          }
          onRemove={(item) => setMinors((current) => current.filter((entry) => entry.program !== item.program))}
          renderPillExtra={renderStatusDropdown(setMinors, forceIntended)}
          emptyPlaceholder="Undecided — search to add a minor"
        />
      </div>
    </div>
  );
}

type InterestsFieldProps = {
  catalogs: Catalogs | null;
  interests: string[];
  setInterests: Dispatch<SetStateAction<string[]>>;
};

/** Interests: one `CatalogSearch` over the subject catalog, plus a
 * free-typed custom entry (`allowCustom`). */
export function InterestsField({ catalogs, interests, setInterests }: InterestsFieldProps) {
  return (
    <div className="mb-9">
      <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
        What area(s) are you interested in?
      </h2>
      <p className="mb-4 font-ui text-[13px] text-gburg-gray">Search College departments, or add your own.</p>
      <CatalogSearch
        label="Search interests"
        placeholder="Search interests…"
        options={(catalogs?.interests ?? []).map((name) => ({ id: name, label: name }))}
        loading={catalogs === null}
        items={interests}
        getId={(name) => name}
        getName={(name) => name}
        onAdd={(option) => setInterests((current) => (current.includes(option.id) ? current : [...current, option.id]))}
        onRemove={(name) => setInterests((current) => current.filter((entry) => entry !== name))}
        allowCustom
        emptyPlaceholder="No interests added yet"
      />
    </div>
  );
}

type CoursesFieldProps = {
  catalogs: Catalogs | null;
  courses: CourseSelection[];
  setCourses: Dispatch<SetStateAction<CourseSelection[]>>;
  department: string;
  setDepartment: (department: string) => void;
};

/** Courses: a department filter plus a `CatalogSearch` over the course
 * catalog (locked behind `COURSE_SEARCH_MIN_CHARS` typed, or a department
 * picked — the catalog is far larger than any other field's). Each pick
 * defaults to "completed", toggled to "current" per pill. Dedupes on add by
 * `(course_id, code)`, since `code` alone isn't unique. */
export function CoursesField({ catalogs, courses, setCourses, department, setDepartment }: CoursesFieldProps) {
  const coursesById = useMemo(() => {
    const map = new Map<string, { course_id: string; code: string; title: string; subject: string }>();
    for (const course of catalogs?.courses ?? []) map.set(courseOptionId(course.course_id, course.code), course);
    return map;
  }, [catalogs]);

  const departments = useMemo(() => {
    const codes = new Set((catalogs?.courses ?? []).map((course) => course.subject));
    return Array.from(codes).sort();
  }, [catalogs]);

  const courseOptions: CatalogOption[] = useMemo(() => {
    const all = catalogs?.courses ?? [];
    const narrowed = department ? all.filter((course) => course.subject === department) : all;
    return narrowed.map((course) => ({
      id: courseOptionId(course.course_id, course.code),
      label: `${course.code} — ${course.title}`,
    }));
  }, [catalogs, department]);

  const setCourseStatus = (courseId: string, code: string, status: CourseStatus) => {
    setCourses((current) =>
      current.map((entry) => (entry.course_id === courseId && entry.code === code ? { ...entry, status } : entry)),
    );
  };

  const renderCourseStatusDropdown = (item: CourseSelection) => (
    <select
      value={item.status}
      onChange={(event) => setCourseStatus(item.course_id, item.code, event.target.value as CourseStatus)}
      aria-label={`${item.code} status`}
      className="rounded-full border-none bg-white/15 py-0.5 pl-2 pr-5 font-ui text-[11px] font-medium uppercase tracking-wide text-white outline-none hover:bg-white/25"
    >
      <option value="completed" className="text-gburg-ink">Completed</option>
      <option value="current" className="text-gburg-ink">Current</option>
    </select>
  );

  return (
    <div className="mb-10">
      <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
        Which courses have you completed or are you currently taking?
      </h2>
      <p className="mb-4 font-ui text-[13px] text-gburg-gray">
        Pick a department to browse, or search by code or title; mark each as “completed” or “current”.
      </p>
      <CatalogSearch
        label="Search courses"
        placeholder="Search by code or title…"
        options={courseOptions}
        loading={catalogs === null}
        items={courses}
        beforeBox={
          <DepartmentDropdown value={department} onChange={setDepartment} options={departments} disabled={catalogs === null} />
        }
        getId={(item) => courseOptionId(item.course_id, item.code)}
        getName={(item) => item.code}
        onAdd={(option) => {
          const match = coursesById.get(option.id);
          if (!match) return;
          setCourses((current) =>
            current.some((entry) => entry.course_id === match.course_id && entry.code === match.code)
              ? current
              : [...current, { course_id: match.course_id, code: match.code, status: 'completed' }],
          );
        }}
        onRemove={(item) => setCourses((current) => current.filter((entry) => !(entry.course_id === item.course_id && entry.code === item.code)))}
        renderPillExtra={renderCourseStatusDropdown}
        alwaysBrowsable={Boolean(department)}
        minChars={COURSE_SEARCH_MIN_CHARS}
        lockedMessage={`Type ${COURSE_SEARCH_MIN_CHARS}+ characters or pick a department to browse.`}
        emptyPlaceholder="No courses added yet"
      />
    </div>
  );
}
