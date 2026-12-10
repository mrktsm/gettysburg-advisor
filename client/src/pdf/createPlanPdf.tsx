import { pdf } from '@react-pdf/renderer';
import type { PlanEntry } from '../chat/plan';
import { buildPlanPdf, planPdfFilename, type PdfProgramProgress } from '../chat/planPdf';
import { PlanDocument } from './PlanDocument';

/** Builds the plan's PDF in the browser. Nothing is sent to the server. `progress`
 * (FR-37) is already fetched and filtered to declared-only by the caller — this
 * stays a pure builder, with no fetch of its own. */
export async function createPlanPdf(plan: PlanEntry[], studentName: string | null, progress: PdfProgramProgress[] = []) {
  const model = buildPlanPdf(plan, { studentName, progress });
  const blob = await pdf(<PlanDocument plan={model} />).toBlob();
  return { blob, filename: planPdfFilename(model.generatedOn) };
}
