// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { previewPlan } from '../chat/coursePreview';
import { PlanPdfButton } from './PlanPdfButton';

vi.mock('../chat/coursePanel', () => ({ useCoursePanel: () => ({ plan: previewPlan }) }));
vi.mock('../pdf/createPlanPdf', () => ({
  createPlanPdf: async () => ({ blob: new Blob(['%PDF-'], { type: 'application/pdf' }), filename: 'course-plan-test.pdf' }),
}));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:plan');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('PlanPdfButton', () => {
  it('is called Summarize', () => {
    render(<PlanPdfButton />);
    expect(screen.getByRole('button', { name: 'Summarize' })).toBeTruthy();
  });

  // React's StrictMode (on under `npm run dev`) mounts, unmounts, and remounts once. The button used
  // to treat that as leaving the page and then ignored its own result, so it said "Summarizing…" forever.
  it.each([
    ['normally', false],
    ['under StrictMode', true],
  ])('shows the preview when clicked, %s, and downloads nothing yet', async (_name, strict) => {
    const view = <PlanPdfButton studentName="Ada" />;
    render(strict ? <StrictMode>{view}</StrictMode> : view);
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    expect(await screen.findByRole('dialog', { name: 'Plan summary preview' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Summarize' })).toBeTruthy();
    expect(screen.getByTitle('Plan summary PDF').getAttribute('src')).toContain('blob:plan');
  });

  it('frees the PDF when the preview is closed', async () => {
    render(<StrictMode><PlanPdfButton /></StrictMode>);
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:plan');
  });
});
