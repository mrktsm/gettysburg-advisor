import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { cn } from '../lib/utils';
import { ClassYearField, CoursesField, InterestsField, MajorsMinorsField } from './ProfileFields';
import { fetchCatalogs, submitProfile } from '../session/intake';
import type { Catalogs, CourseSelection, Profile, ProgramSelection } from '../session/intake';

type IntakeBoardProps = {
  /** The saved profile to resume from, or null for a never-saved one. */
  initialProfile: Profile | null;
  onSaved: (profile: Profile) => void;
  /** Present only for the mid-conversation "Complete your profile" re-entry —
   * a way back to the conversation without completing intake. */
  onBack?: () => void;
};

/** One board, every field visible at once (not a wizard). Class year is the
 * only mandatory field; Continue is disabled until it's chosen. Composed
 * from `ProfileFields.tsx`'s shared field sections, which `ProfilePanel`
 * (spec-1-4) also composes, so the underlying `CatalogSearch` wiring,
 * declared/intended and completed/current toggles, department filter, and
 * dedupe-on-add logic live in one place, not two. */
export function IntakeBoard({ initialProfile, onSaved, onBack }: IntakeBoardProps) {
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [classYear, setClassYear] = useState<string | null>(initialProfile?.class_year ?? null);
  const [interests, setInterests] = useState<string[]>(initialProfile?.interests ?? []);
  const [majors, setMajors] = useState<ProgramSelection[]>(initialProfile?.majors ?? []);
  const [minors, setMinors] = useState<ProgramSelection[]>(initialProfile?.minors ?? []);
  const [courses, setCourses] = useState<CourseSelection[]>(initialProfile?.courses ?? []);
  const [department, setDepartment] = useState('');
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

  const handleContinue = async () => {
    if (!classYear || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const profile = await submitProfile({ classYear, interests, majors, minors, courses });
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

        <ClassYearField classYear={classYear} onSelect={setClassYear} />
        <MajorsMinorsField catalogs={catalogs} majors={majors} setMajors={setMajors} minors={minors} setMinors={setMinors} />
        <InterestsField catalogs={catalogs} interests={interests} setInterests={setInterests} />
        <CoursesField catalogs={catalogs} courses={courses} setCourses={setCourses} department={department} setDepartment={setDepartment} />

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
