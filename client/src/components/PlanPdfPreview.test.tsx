// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanPdfPreview } from './PlanPdfPreview';

afterEach(cleanup);

describe('PlanPdfPreview', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  const setup = (onSendEmail = vi.fn().mockResolvedValue({ status: 'sent' }), hasProfile = false) => {
    const onDownload = vi.fn();
    const onClose = vi.fn();
    render(<PlanPdfPreview url="blob:test-pdf" hasProfile={hasProfile} onDownload={onDownload} onSendEmail={onSendEmail} onClose={onClose} />);
    return { onDownload, onClose, onSendEmail };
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

  it('asks for an email the first time, then sends straight away once remembered (no profile to ask about)', async () => {
    const { onSendEmail } = setup();
    fireEvent.click(screen.getByRole('button', { name: /send to email/i }));
    expect(screen.getByRole('dialog', { name: 'Send plan summary by email' })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('username'), { target: { value: 'jdoe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(onSendEmail).toHaveBeenCalledWith('jdoe@gettysburg.edu', false));
    await waitFor(() => expect(screen.getByText(/sent to jdoe@gettysburg\.edu/i)).toBeTruthy());

    cleanup();
    const second = setup(vi.fn().mockResolvedValue({ status: 'sent' }));
    fireEvent.click(screen.getByRole('button', { name: /send to email/i }));
    expect(screen.queryByRole('dialog', { name: 'Send plan summary by email' })).toBeNull();
    await waitFor(() => expect(second.onSendEmail).toHaveBeenCalledWith('jdoe@gettysburg.edu', false));
  });

  it('asks whether to also attach the profile when there is one, before sending', async () => {
    const { onSendEmail } = setup(vi.fn().mockResolvedValue({ status: 'sent' }), true);
    fireEvent.click(screen.getByRole('button', { name: /send to email/i }));
    fireEvent.change(screen.getByPlaceholderText('username'), { target: { value: 'jdoe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSendEmail).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Also send your profile?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Include my profile' }));
    await waitFor(() => expect(onSendEmail).toHaveBeenCalledWith('jdoe@gettysburg.edu', true));
  });

  it('"Just the PDF" sends without the profile', async () => {
    const { onSendEmail } = setup(vi.fn().mockResolvedValue({ status: 'sent' }), true);
    fireEvent.click(screen.getByRole('button', { name: /send to email/i }));
    fireEvent.change(screen.getByPlaceholderText('username'), { target: { value: 'jdoe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Just the PDF' }));
    await waitFor(() => expect(onSendEmail).toHaveBeenCalledWith('jdoe@gettysburg.edu', false));
  });

  it('rejects a full address pasted into the username field', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /send to email/i }));
    fireEvent.change(screen.getByPlaceholderText('username'), { target: { value: 'jdoe@gmail.com' } });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('cancelling the popup does not send anything', () => {
    const { onSendEmail } = setup();
    fireEvent.click(screen.getByRole('button', { name: /send to email/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Send plan summary by email' })).toBeNull();
    expect(onSendEmail).not.toHaveBeenCalled();
  });

  it('shows a failure message without throwing', async () => {
    const onSendEmail = vi.fn().mockResolvedValue({ status: 'failed', message: 'SMTP is down.' });
    setup(onSendEmail);
    fireEvent.click(screen.getByRole('button', { name: /send to email/i }));
    fireEvent.change(screen.getByPlaceholderText('username'), { target: { value: 'jdoe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByText('SMTP is down.')).toBeTruthy());
  });
});
