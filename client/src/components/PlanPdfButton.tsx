import { useEffect, useRef, useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { useCoursePanel } from '../chat/coursePanel';
import { buildPdfProgress } from '../chat/planPdf';
import { savePdf } from '../pdf/savePdf';
import { sendPlanPdfEmail } from '../session/intake';
import { fetchDegreeProgress, fetchMajorProgress, fetchMinorProgress } from '../session/degreeProgress';
import { PlanPdfPreview } from './PlanPdfPreview';

type PlanPdfButtonProps = {
  /** Printed on the PDF's header when the student has given a name. */
  studentName?: string | null;
  /** Whether this session has a saved profile — the "Send to Email" popup
   * only offers to attach it when there's something to attach. */
  hasProfile?: boolean;
};

type Preview = { url: string; filename: string; blob: Blob };

/**
 * In the plan's header: builds the plan as a PDF, shows it for review, and saves it when the student
 * chooses to. The PDF library is large, so it loads on the first press rather than with the app.
 */
export function PlanPdfButton({ studentName = null, hasProfile = false }: PlanPdfButtonProps) {
  const { plan } = useCoursePanel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const previewRef = useRef<Preview | null>(null);
  previewRef.current = preview;
  useEffect(() => {
    // Set again on every mount: in development React mounts, unmounts, and remounts once
    // (StrictMode), and without this the flag would stay false and every update below would be skipped.
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
    };
  }, []);

  const summarize = async () => {
    if (busy || plan.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      // The Gettysburg Curriculum always fetches, profile or not — it applies to
      // every student regardless, and the server evaluates it against zero
      // completed courses rather than special-casing "no profile." Majors/minors
      // only fetch with a profile to resolve them from (preview mode included) —
      // without one they'd just come back `not_applicable` anyway. A genuine
      // fetch failure here degrades to an empty progress section rather than
      // blocking the plan PDF the student actually asked for.
      let progress: ReturnType<typeof buildPdfProgress> = [];
      try {
        const [curriculumResult, majorResult, minorResult] = await Promise.all([
          fetchDegreeProgress('curriculum'),
          hasProfile ? fetchMajorProgress() : Promise.resolve({ status: 'not_applicable' as const }),
          hasProfile ? fetchMinorProgress() : Promise.resolve({ status: 'not_applicable' as const }),
        ]);
        progress = buildPdfProgress(
          curriculumResult.status === 'ok' ? curriculumResult.programs : [],
          majorResult.status === 'ok' ? majorResult.programs : [],
          minorResult.status === 'ok' ? minorResult.programs : [],
        );
      } catch {
        progress = [];
      }
      const { createPlanPdf } = await import('../pdf/createPlanPdf');
      const { blob, filename } = await createPlanPdf(plan, studentName, progress);
      const url = URL.createObjectURL(blob);
      if (mounted.current) setPreview({ url, filename, blob });
      else URL.revokeObjectURL(url);
    } catch {
      if (mounted.current) setError('Unable to generate a summary. Please try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const closePreview = () => {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
    buttonRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="plan-pdf-anchor">
      <button
        ref={buttonRef}
        type="button"
        aria-disabled={busy}
        onClick={summarize}
        className="flex items-center gap-2 rounded-full border border-black/10 bg-white px-4 py-2 font-sans text-[14px] text-gburg-blue transition-colors hover:bg-[#f5f6f8] aria-disabled:cursor-wait aria-disabled:text-gburg-gray"
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileText className="size-4" aria-hidden="true" />}
        {busy ? 'Summarizing…' : 'Summarize'}
      </button>
      {error && (
        <p role="alert" className="absolute right-0 top-full z-10 mt-2 w-60 rounded-xl border border-red-200 bg-red-50 px-3 py-2 font-sans text-[13px] text-red-800">
          {error}
        </p>
      )}
      {preview && (
        <PlanPdfPreview
          url={preview.url}
          hasProfile={hasProfile}
          onDownload={() => savePdf(preview.url, preview.filename)}
          onSendEmail={(email, includeProfile) => sendPlanPdfEmail(email, preview.blob, preview.filename, includeProfile)}
          onClose={closePreview}
        />
      )}
    </div>
  );
}

/**
 * A second way to reach the same summarize action, in the chat's
 * bottom-left corner, vertically centered against the composer beside it
 * (see where this is rendered in `Conversation.tsx`) — the plan's own
 * header already has one once "Your plan" is open (`PlanPdfButton`
 * above), so this one hides itself exactly then rather than showing a
 * redundant second control right next to the first.
 */
export function ChatCornerSummarizeButton(props: PlanPdfButtonProps) {
  const { planOpen } = useCoursePanel();
  if (planOpen) return null;
  return (
    <div className="pointer-events-auto">
      <PlanPdfButton {...props} />
    </div>
  );
}
