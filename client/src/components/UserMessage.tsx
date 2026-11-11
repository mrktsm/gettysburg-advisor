import { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';

type UserMessageProps = {
  content: string;
  disabled: boolean;
  onEdit: (text: string) => void;
};

/** The student's bubble and its hover action, with an inline edit form. */
export function UserMessage({ content, disabled, onEdit }: UserMessageProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (!editing && returnFocus.current) {
      editButtonRef.current?.focus();
      returnFocus.current = false;
    }
  }, [editing]);

  const close = () => {
    setEditing(false);
    returnFocus.current = true;
  };

  return (
    <div className="group/message flex justify-end gap-2">
      {!editing && (
        <button
          ref={editButtonRef}
          type="button"
          aria-label="Edit message"
          title="Edit message"
          disabled={disabled}
          onClick={() => { setDraft(content); setEditing(true); }}
          className="message-edit-action mt-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gburg-ink/60 opacity-0 transition-opacity hover:bg-gburg-blue/5 hover:text-gburg-blue focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gburg-blue group-hover/message:opacity-100 disabled:pointer-events-none disabled:opacity-0"
        >
          <Pencil aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
      {editing ? (
        <form
          className="w-full rounded-[28px] bg-gburg-blue/[0.05] p-4 font-ui"
          onSubmit={(event) => {
            event.preventDefault();
            if (disabled || !draft.trim()) return;
            onEdit(draft.trim());
            close();
          }}
        >
          <textarea
            autoFocus
            aria-label="Edit message text"
            value={draft}
            rows={Math.min(10, Math.max(3, draft.split('\n').length))}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={(event) => {
              const input = event.currentTarget;
              input.setSelectionRange(input.value.length, input.value.length);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') { event.preventDefault(); close(); }
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            className="w-full resize-y bg-transparent text-[17px] leading-[1.45] text-gburg-ink outline-none md:text-[18px]"
          />
          <div className="mt-3 flex justify-end gap-2 text-sm">
            <button type="button" onClick={close} className="rounded-full bg-white px-4 py-2 hover:bg-gray-100">Cancel</button>
            <button type="submit" disabled={disabled || !draft.trim()} className="rounded-full bg-gburg-blue px-4 py-2 text-white hover:bg-[#0a3f87] disabled:opacity-40">Save & send</button>
          </div>
        </form>
      ) : (
        <div className="animate-rise-in max-w-[80%] whitespace-pre-wrap break-words rounded-[32px] bg-gburg-blue/[0.05] px-5 py-3.5 font-ui text-[17px] leading-[1.45] tracking-[-0.01em] text-gburg-ink [overflow-wrap:anywhere] md:text-[18px]">
          {content}
        </div>
      )}
    </div>
  );
}
