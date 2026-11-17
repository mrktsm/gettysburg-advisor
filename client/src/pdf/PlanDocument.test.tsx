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

  it('renders no progress page at all when there is nothing to report (FR-37)', async () => {
    const withoutProgress = await renderToBuffer(<PlanDocument plan={buildPlanPdf(previewPlan, { studentName: 'Ada' })} />);
    const withProgress = await renderToBuffer(<PlanDocument plan={buildPlanPdf(previewPlan, {
      studentName: 'Ada',
      progress: [
        { title: 'Gettysburg Curriculum', available: true, lines: [{ name: 'Humanities', status: 'met', satisfyingCount: 1, minCount: 1 }] },
        { title: 'Computer Science - BS', available: false, lines: [] },
      ],
    })} />);
    expect(withProgress.subarray(0, 5).toString()).toBe('%PDF-');
    // A real extra page with real content, not a no-op.
    expect(withProgress.length).toBeGreaterThan(withoutProgress.length);
  });

  it('renders a progress-only plan (no courses at all) without failing', async () => {
    const buffer = await renderToBuffer(<PlanDocument plan={buildPlanPdf([], {
      progress: [{ title: 'Gettysburg Curriculum', available: true, lines: [{ name: 'Humanities', status: 'not_met', satisfyingCount: 0, minCount: 1 }] }],
    })} />);
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
