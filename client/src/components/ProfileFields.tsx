import { useMemo, type Dispatch, type SetStateAction } from 'react';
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

const CLASS_YEARS: { label: string; selectable: boolean }[] = [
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

function renderStatusDropdown(setList: ListSetter) {
  return (item: ProgramSelection) => (
    <select
      value={item.status}
      onChange={(event) =>
        setList((current) =>
          current.map((entry) =>
            entry.program === item.program ? { ...entry, status: event.target.value as ProgramStatus } : entry,
          ),
        )
      }
      aria-label={`${item.program} status`}
      className="rounded-full border-none bg-white/15 py-0.5 pl-2 pr-5 font-ui text-[11px] font-medium uppercase tracking-wide text-white outline-none hover:bg-white/25"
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
};

/** Majors/minors: each its own `CatalogSearch` over the program catalog.
 * Every new pick defaults to "intended"; its pill's dropdown toggles
 * "declared". Dedupes on add by program name. */
export function MajorsMinorsField({ catalogs, majors, setMajors, minors, setMinors }: MajorsMinorsFieldProps) {
  return (
    <div className="mb-9">
      <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
        What is your intended or declared major/minor?
      </h2>
      <p className="mb-4 font-ui text-[13px] text-gburg-gray">
        Search and add any that apply. Each new pick defaults to “intended”; use its dropdown to mark “declared”.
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
              current.some((entry) => entry.program === option.id) ? current : [...current, { program: option.id, status: 'intended' }],
            )
          }
          onRemove={(item) => setMajors((current) => current.filter((entry) => entry.program !== item.program))}
          renderPillExtra={renderStatusDropdown(setMajors)}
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
              current.some((entry) => entry.program === option.id) ? current : [...current, { program: option.id, status: 'intended' }],
            )
          }
          onRemove={(item) => setMinors((current) => current.filter((entry) => entry.program !== item.program))}
          renderPillExtra={renderStatusDropdown(setMinors)}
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
          <select
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            aria-label="Department"
            disabled={catalogs === null}
            className="shrink-0 rounded-2xl border-[1.5px] border-gburg-blue bg-white px-4 py-2.5 font-ui text-[15px] text-gburg-ink outline-none disabled:opacity-50"
          >
            <option value="">All departments…</option>
            {departments.map((code) => (
              <option key={code} value={code}>{code}</option>
            ))}
          </select>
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
