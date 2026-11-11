// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanPdfPreview } from './PlanPdfPreview';

afterEach(cleanup);

describe('PlanPdfPreview', () => {
  const setup = () => {
    const onDownload = vi.fn();
    const onClose = vi.fn();
    render(<PlanPdfPreview url="blob:test-pdf" onDownload={onDownload} onClose={onClose} />);
    return { onDownload, onClose };
  };

  it('shows the PDF before anything is downloaded', () => {
    const { onDownload } = setup();
    expect(screen.getByRole('dialog', { name: 'Plan summary preview' })).toBeTruthy();
    expect(screen.getByTitle('Plan summary PDF').getAttribute('src')).toContain('blob:test-pdf');
    expect(onDownload).not.toHaveBeenCalled();
  });

  it('downloads only when asked', () => {
    const { onDownload, onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: /download pdf/i }));
    expect(onDownload).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes with the close button, Escape, or a click outside, and not on a click inside', () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('keeps Escape from also closing the panel underneath', () => {
    setup();
    const panelListener = vi.fn();
    window.addEventListener('keydown', panelListener);
    fireEvent.keyDown(window, { key: 'Escape' });
    window.removeEventListener('keydown', panelListener);
    expect(panelListener).not.toHaveBeenCalled();
  });
});
