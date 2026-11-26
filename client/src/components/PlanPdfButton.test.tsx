// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { previewPlan } from '../chat/coursePreview';
import { PlanPdfButton } from './PlanPdfButton';
import type { createPlanPdf } from '../pdf/createPlanPdf';

const { createPlanPdfMock, fetchDegreeProgressMock, fetchMajorProgressMock, fetchMinorProgressMock } = vi.hoisted(() => ({
  createPlanPdfMock: vi.fn<typeof createPlanPdf>(async () =>
    ({ blob: new Blob(['%PDF-'], { type: 'application/pdf' }), filename: 'course-plan-test.pdf' })),
  fetchDegreeProgressMock: vi.fn(),
  fetchMajorProgressMock: vi.fn(),
  fetchMinorProgressMock: vi.fn(),
}));
vi.mock('../chat/coursePanel', () => ({ useCoursePanel: () => ({ plan: previewPlan }) }));
vi.mock('../pdf/createPlanPdf', () => ({ createPlanPdf: createPlanPdfMock }));
vi.mock('../session/degreeProgress', () => ({
  fetchDegreeProgress: fetchDegreeProgressMock,
  fetchMajorProgress: fetchMajorProgressMock,
  fetchMinorProgress: fetchMinorProgressMock,
}));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:plan');
  URL.revokeObjectURL = vi.fn();
  createPlanPdfMock.mockClear();
  fetchDegreeProgressMock.mockReset().mockResolvedValue({ status: 'failed' });
  fetchMajorProgressMock.mockReset().mockResolvedValue({ status: 'failed' });
  fetchMinorProgressMock.mockReset().mockResolvedValue({ status: 'failed' });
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

describe('PlanPdfButton graduation progress (FR-37)', () => {
  it('still fetches the Gettysburg Curriculum for a profile-less session, but never majors/minors', async () => {
    fetchDegreeProgressMock.mockResolvedValue({
      status: 'ok',
      programs: [{ program: 'Gettysburg Curriculum', programStatus: 'declared', available: true, programId: 'curriculum', title: 'Gettysburg Curriculum', lines: [] }],
    });
    render(<PlanPdfButton hasProfile={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    await screen.findByRole('dialog');
    expect(fetchDegreeProgressMock).toHaveBeenCalledWith('curriculum');
    expect(fetchMajorProgressMock).not.toHaveBeenCalled();
    expect(fetchMinorProgressMock).not.toHaveBeenCalled();
    const progress = createPlanPdfMock.mock.calls[0][2] as { title: string }[];
    expect(progress.map((p) => p.title)).toEqual(['Gettysburg Curriculum']);
  });

  it('passes the curriculum through and drops an intended major, keeping a declared one', async () => {
    fetchDegreeProgressMock.mockResolvedValue({
      status: 'ok',
      programs: [{ program: 'Gettysburg Curriculum', programStatus: 'declared', available: true, programId: 'curriculum', title: 'Gettysburg Curriculum', lines: [] }],
    });
    fetchMajorProgressMock.mockResolvedValue({
      status: 'ok',
      programs: [
        { program: 'Computer Science - BS', programStatus: 'declared', available: true, programId: 'cs-bs', title: 'Computer Science - BS', lines: [] },
        { program: 'Biology - BA', programStatus: 'intended', available: true, programId: 'bio-ba', title: 'Biology - BA', lines: [] },
      ],
    });
    render(<PlanPdfButton hasProfile={true} />);
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    await screen.findByRole('dialog');
    expect(createPlanPdfMock).toHaveBeenCalledTimes(1);
    const progress = createPlanPdfMock.mock.calls[0][2] as { title: string }[];
    expect(progress.map((p) => p.title)).toEqual(['Gettysburg Curriculum', 'Computer Science - BS']);
  });

  it('degrades to an empty progress section when a fetch fails outright, without blocking the PDF', async () => {
    fetchDegreeProgressMock.mockRejectedValue(new Error('network down'));
    render(<PlanPdfButton hasProfile={true} />);
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    await screen.findByRole('dialog');
    await waitFor(() => expect(createPlanPdfMock).toHaveBeenCalledWith(previewPlan, null, []));
  });
});
