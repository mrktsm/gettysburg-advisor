import { renderToBuffer } from '@react-pdf/renderer';
import { describe, expect, it } from 'vitest';
import { previewPlan } from '../chat/coursePreview';
import { buildPlanPdf } from '../chat/planPdf';
import { PlanDocument } from './PlanDocument';

describe('PlanDocument', () => {
  it('renders the sample plan to a real PDF file', async () => {
    const buffer = await renderToBuffer(<PlanDocument plan={buildPlanPdf(previewPlan, { studentName: 'Ada' })} />);
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(buffer.length).toBeGreaterThan(2000);
  });

  it('renders an empty plan without failing', async () => {
    const buffer = await renderToBuffer(<PlanDocument plan={buildPlanPdf([])} />);
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
