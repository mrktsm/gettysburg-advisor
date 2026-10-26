import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { cn } from '../lib/utils';
import { CatalogSearch } from './CatalogSearch';
import { fetchCatalogs, submitProfile } from '../session/intake';
import type { Catalogs, Profile, ProgramSelection, ProgramStatus } from '../session/intake';

const CLASS_YEARS: { label: string; selectable: boolean }[] = [
  { label: 'First-year', selectable: true },
  { label: 'Sophomore', selectable: true },
  { label: 'Junior', selectable: false },
  { label: 'Senior', selectable: false },
];

type IntakeBoardProps = {
  /** The saved profile to resume from, or null for a never-saved one. */
  initialProfile: Profile | null;
  onSaved: (profile: Profile) => void;
  /** Present only for the mid-conversation "Complete your profile" re-entry —
   * a way back to the conversation without completing intake. */
  onBack?: () => void;
};

/** One board, every field visible at once (not a wizard). Class year is the
 * only mandatory field; Continue is disabled until it's chosen. */
export function IntakeBoard({ initialProfile, onSaved, onBack }: IntakeBoardProps) {
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [classYear, setClassYear] = useState<string | null>(initialProfile?.class_year ?? null);
  const [interests, setInterests] = useState<string[]>(initialProfile?.interests ?? []);
  const [majors, setMajors] = useState<ProgramSelection[]>(initialProfile?.majors ?? []);
  const [minors, setMinors] = useState<ProgramSelection[]>(initialProfile?.minors ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // `saving` state isn't visible until the next render, so a second rapid
  // click on Continue could still read the stale `false` — this ref is
  // synchronous and closes that gap.
  const savingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetchCatalogs()
      .then((loaded) => {
        if (!cancelled) setCatalogs(loaded);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load majors, minors, and interests. Try refreshing.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  type ListSetter = Dispatch<SetStateAction<ProgramSelection[]>>;

  const setStatus = (setList: ListSetter, program: string, status: ProgramStatus) => {
    setList((current) => current.map((entry) => (entry.program === program ? { ...entry, status } : entry)));
  };

  const renderStatusDropdown = (setList: ListSetter) => (item: ProgramSelection) => (
    <select
      value={item.status}
      onChange={(event) => setStatus(setList, item.program, event.target.value as ProgramStatus)}
      aria-label={`${item.program} status`}
      className="rounded-full border-none bg-white/15 py-0.5 pl-2 pr-5 font-ui text-[11px] font-medium uppercase tracking-wide text-white outline-none hover:bg-white/25"
    >
      <option value="intended" className="text-gburg-ink">Intended</option>
      <option value="declared" className="text-gburg-ink">Declared</option>
    </select>
  );

  const handleContinue = async () => {
    if (!classYear || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const profile = await submitProfile({ classYear, interests, majors, minors });
      onSaved(profile);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your answers.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <section className="soft-scroll absolute inset-0 overflow-y-auto px-4 py-10 md:px-8">
      <div className="mx-auto max-w-[720px] rounded-[40px] bg-white px-7 py-10 shadow-[0_10px_30px_rgb(1_14_36/0.06)] md:rounded-[48px] md:px-14 md:py-12">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            disabled={saving}
            className="mb-6 flex items-center gap-1.5 font-ui text-[15px] text-gburg-blue hover:underline disabled:cursor-not-allowed disabled:text-gburg-gray disabled:no-underline"
          >
            <ArrowLeft className="h-4 w-4" /> Back to conversation
          </button>
        )}

        <p className="mb-8 font-ui text-[14px] font-medium text-gburg-gray">A few quick questions</p>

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
                  onClick={() => selectable && setClassYear(label)}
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

        <div className="mb-9">
          <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
            What is your intended or declared major/minor?
          </h2>
          <p className="mb-4 font-ui text-[13px] text-gburg-gray">
            Search and add any that apply — each new pick defaults to “intended”; use its dropdown to mark “declared”.
          </p>
          <div className="mb-6">
            <p className="mb-2 font-ui text-[13px] font-medium text-gburg-gray">Majors</p>
            <CatalogSearch
              label="Search majors"
              placeholder="Search majors…"
              options={catalogs?.majors ?? []}
              loading={catalogs === null}
              items={majors}
              getName={(item) => item.program}
              onAdd={(program) =>
                setMajors((current) => (current.some((entry) => entry.program === program) ? current : [...current, { program, status: 'intended' }]))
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
              options={catalogs?.minors ?? []}
              loading={catalogs === null}
              items={minors}
              getName={(item) => item.program}
              onAdd={(program) =>
                setMinors((current) => (current.some((entry) => entry.program === program) ? current : [...current, { program, status: 'intended' }]))
              }
              onRemove={(item) => setMinors((current) => current.filter((entry) => entry.program !== item.program))}
              renderPillExtra={renderStatusDropdown(setMinors)}
              emptyPlaceholder="Undecided — search to add a minor"
            />
          </div>
        </div>

        <div className="mb-10">
          <h2 className="mb-1 font-serif text-[21px] font-normal tracking-[-0.01em] text-gburg-blue">
            What area(s) are you interested in?
          </h2>
          <p className="mb-4 font-ui text-[13px] text-gburg-gray">Search College departments, or add your own.</p>
          <CatalogSearch
            label="Search interests"
            placeholder="Search interests…"
            options={catalogs?.interests ?? []}
            loading={catalogs === null}
            items={interests}
            getName={(name) => name}
            onAdd={(name) => setInterests((current) => (current.includes(name) ? current : [...current, name]))}
            onRemove={(name) => setInterests((current) => current.filter((entry) => entry !== name))}
            allowCustom
            emptyPlaceholder="No interests added yet"
          />
        </div>

        {error && (
          <p role="alert" className="mb-6 font-ui text-[14px] text-red-700">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleContinue}
            disabled={!classYear || saving}
            className={cn(
              'flex items-center gap-2 rounded-full px-7 py-3.5 font-ui text-[17px] font-medium text-white transition-colors',
              classYear && !saving ? 'bg-gburg-blue hover:bg-[#0a3f87]' : 'cursor-not-allowed bg-gburg-blue/40',
            )}
          >
            {saving ? 'Saving…' : 'Continue'} <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
