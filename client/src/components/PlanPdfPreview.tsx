import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, X } from 'lucide-react';

type PlanPdfPreviewProps = {
  /** An object URL for the finished PDF. */
  url: string;
  onDownload: () => void;
  onClose: () => void;
};

/**
 * The PDF in a window over the chat, shown before anything is saved. It is drawn on the page body
 * rather than inside the plan panel, whose slide-in transform would otherwise trap and clip it.
 */
export function PlanPdfPreview({ url, onDownload, onClose }: PlanPdfPreviewProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    // Captured and stopped here so Escape closes only the preview, not the plan panel under it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/25 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Plan summary preview"
        onClick={(event) => event.stopPropagation()}
        className="flex h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white font-sans text-gburg-ink shadow-2xl"
      >
        <header className="flex items-center justify-between gap-4 border-b border-black/10 px-6 py-4">
          <div>
            <h2 className="font-serif text-[20px] text-gburg-blue">Plan summary</h2>
            <p className="mt-0.5 text-[13px] text-gburg-gray">Preview. Nothing is saved until you download it.</p>
          </div>
          <div className="flex items-center gap-2">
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
    </div>,
    document.body,
  );
}
