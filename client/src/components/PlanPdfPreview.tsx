import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, Mail, X } from 'lucide-react';
import { getRememberedEmailUsername, rememberEmailUsername } from '../session/intake';
import type { ExportEmailResult } from '../session/intake';

type PlanPdfPreviewProps = {
  /** An object URL for the finished PDF. */
  url: string;
  /** Whether this session has a saved profile — only then does the "also
   * send my profile?" question make sense to ask. */
  hasProfile?: boolean;
  onDownload: () => void;
  /** Sends the PDF to a `@gettysburg.edu` address, optionally with the
   * saved profile attached too; throws only on a validation error, same
   * contract as `sendPlanPdfEmail`. */
  onSendEmail: (email: string, includeProfile: boolean) => Promise<ExportEmailResult>;
  onClose: () => void;
};

/** Where the "Send to Email" flow is: idle, asking for an address it
 * doesn't already have remembered, asking whether to also attach the
 * profile, mid-send, or settled either way. */
type SendStep = 'idle' | 'need-email' | 'confirm-include' | 'sending' | 'sent' | 'failed';

/**
 * The PDF in a window over the chat, shown before anything is saved. It is drawn on the page body
 * rather than inside the plan panel, whose slide-in transform would otherwise trap and clip it.
 */
export function PlanPdfPreview({ url, hasProfile = false, onDownload, onSendEmail, onClose }: PlanPdfPreviewProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [sendStep, setSendStep] = useState<SendStep>('idle');
  const [emailUsername, setEmailUsername] = useState(() => getRememberedEmailUsername());
  // Set once the address is known (remembered, or just typed and
  // confirmed), while `confirm-include` asks the follow-up question before
  // the actual send fires.
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [sendMessage, setSendMessage] = useState<string | null>(null);
  const sendingRef = useRef(false);

  const cancelSteps: SendStep[] = ['need-email', 'confirm-include'];

  useEffect(() => {
    closeRef.current?.focus();
    // Captured and stopped here so Escape closes only the preview, not the plan panel under it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (cancelSteps.includes(sendStep)) {
        setSendStep('idle');
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, sendStep]);

  // "Sent"/"failed" settle back to idle on their own, so the button returns
  // to its usual label instead of staying stuck on a one-time result.
  useEffect(() => {
    if (sendStep !== 'sent' && sendStep !== 'failed') return;
    const timer = window.setTimeout(() => setSendStep('idle'), 3200);
    return () => window.clearTimeout(timer);
  }, [sendStep]);

  const attemptSend = async (email: string, includeProfile: boolean) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSendStep('sending');
    setSendMessage(null);
    try {
      const result = await onSendEmail(email, includeProfile);
      setSendStep(result.status);
      setSendMessage(result.message ?? (result.status === 'sent' ? `Sent to ${email}.` : null));
    } catch (cause) {
      setSendStep('failed');
      setSendMessage(cause instanceof Error ? cause.message : 'Could not send the email.');
    } finally {
      sendingRef.current = false;
    }
  };

  // Once the address is known, either way, ask whether to also attach the
  // profile when there's one to attach — otherwise there's nothing to ask, so
  // go straight to sending just the PDF.
  const proceedWithEmail = (email: string) => {
    setPendingEmail(email);
    if (hasProfile) setSendStep('confirm-include');
    else attemptSend(email, false);
  };

  const handleSendClick = () => {
    const remembered = getRememberedEmailUsername();
    if (remembered) {
      proceedWithEmail(`${remembered}@gettysburg.edu`);
      return;
    }
    setSendStep('need-email');
  };

  const trimmedUsername = emailUsername.trim();
  const usernameInvalid = /[\s@]/.test(trimmedUsername);

  const handleConfirmEmail = (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmedUsername || usernameInvalid) return;
    rememberEmailUsername(trimmedUsername);
    proceedWithEmail(`${trimmedUsername}@gettysburg.edu`);
  };

  const sendLabel = sendStep === 'sending' ? 'Sending…' : sendStep === 'sent' ? 'Sent' : sendStep === 'failed' ? 'Try again' : 'Send to Email';

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/25 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Plan summary preview"
        onClick={(event) => event.stopPropagation()}
        className="flex h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white font-sans text-gburg-ink shadow-2xl"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 px-6 py-4">
          <div>
            <h2 className="font-serif text-[20px] text-gburg-blue">Plan summary</h2>
            <p className="mt-0.5 text-[13px] text-gburg-gray">
              {sendMessage ?? 'Preview. Nothing is saved until you download it.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSendClick}
              aria-disabled={sendStep === 'sending'}
              className="flex items-center gap-2 rounded-full bg-gburg-blue px-4 py-2 text-[14px] text-white hover:opacity-90 aria-disabled:cursor-wait aria-disabled:opacity-60"
            >
              <Mail className="size-4" aria-hidden="true" /> {sendLabel}
            </button>
            <button
              type="button"
              onClick={onDownload}
              className="flex items-center gap-2 rounded-full bg-gburg-blue px-4 py-2 text-[14px] text-white hover:opacity-90"
            >
              <FileDown className="size-4" aria-hidden="true" /> Download PDF
            </button>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close preview" className="rounded-full p-1.5 hover:bg-black/5">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
        </header>
        <iframe title="Plan summary PDF" src={`${url}#view=FitH`} className="min-h-0 w-full flex-1 bg-[#f5f6f8]" />
      </div>

      {/* A small popup, same pattern as the intake board's post-save prompt: asks for an
          address only when one isn't already remembered from elsewhere this tab. */}
      {sendStep === 'need-email' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Send plan summary by email"
          onClick={(event) => event.stopPropagation()}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/30 px-4"
        >
          <form onSubmit={handleConfirmEmail} className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-[0_20px_50px_rgb(1_14_36/0.2)]">
            <h2 className="mb-1 font-serif text-[19px] font-normal tracking-[-0.01em] text-gburg-blue">
              What's your Gettysburg email?
            </h2>
            <p className="mb-4 font-ui text-[13px] text-gburg-gray">We'll send the PDF there.</p>
            <div className="mb-2 flex items-center overflow-hidden rounded-2xl border-[1.5px] border-gburg-blue bg-white focus-within:outline-none">
              <input
                type="text"
                inputMode="email"
                autoFocus
                aria-label="Gettysburg email username — your address will be this plus @gettysburg.edu"
                placeholder="username"
                value={emailUsername}
                onChange={(event) => setEmailUsername(event.target.value)}
                className="min-w-0 flex-1 bg-transparent px-4 py-2.5 font-ui text-[16px] text-gburg-blue placeholder:text-gburg-gray/70 focus:outline-none"
              />
              <span className="shrink-0 pr-4 font-ui text-[16px] text-gburg-gray">@gettysburg.edu</span>
            </div>
            {usernameInvalid && (
              <p role="alert" className="mb-2 font-ui text-[13px] text-red-700">
                Enter just your username, not a full email address.
              </p>
            )}
            <div className="mt-4 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setSendStep('idle')}
                className="rounded-full border-[1.5px] border-gburg-blue px-5 py-2.5 font-ui text-[15px] font-medium text-gburg-blue transition-colors hover:bg-gburg-sand"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!trimmedUsername || usernameInvalid}
                className="rounded-full bg-gburg-blue px-6 py-2.5 font-ui text-[15px] font-medium text-white transition-colors hover:bg-[#0a3f87] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Send
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Same pattern as the intake board's own post-save prompt: asks whether to
          also attach the saved profile, so the student can resume from it later. */}
      {sendStep === 'confirm-include' && pendingEmail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Also send your profile?"
          onClick={(event) => event.stopPropagation()}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/30 px-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-[0_20px_50px_rgb(1_14_36/0.2)]">
            <h2 className="mb-1 font-serif text-[19px] font-normal tracking-[-0.01em] text-gburg-blue">
              Also send a copy of your profile?
            </h2>
            <p className="mb-5 font-ui text-[13px] text-gburg-gray">
              You can use it to pick up where you left off on a later visit.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => attemptSend(pendingEmail, false)}
                className="rounded-full border-[1.5px] border-gburg-blue px-5 py-2.5 font-ui text-[15px] font-medium text-gburg-blue transition-colors hover:bg-gburg-sand"
              >
                Just the PDF
              </button>
              <button
                type="button"
                onClick={() => attemptSend(pendingEmail, true)}
                className="rounded-full bg-gburg-blue px-6 py-2.5 font-ui text-[15px] font-medium text-white transition-colors hover:bg-[#0a3f87]"
              >
                Include my profile
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
