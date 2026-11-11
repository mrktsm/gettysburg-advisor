import { pdf } from '@react-pdf/renderer';
import type { PlanEntry } from '../chat/plan';
import { buildPlanPdf, planPdfFilename } from '../chat/planPdf';
import { PlanDocument } from './PlanDocument';

/** Builds the plan's PDF in the browser. Nothing is sent to the server. */
export async function createPlanPdf(plan: PlanEntry[], studentName: string | null) {
  const model = buildPlanPdf(plan, { studentName });
  const blob = await pdf(<PlanDocument plan={model} />).toBlob();
  return { blob, filename: planPdfFilename(model.generatedOn) };
}
