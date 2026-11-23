import { useCoursePanel } from '../chat/coursePanel';
import type { RetentionStatus } from '../session/tabState';

/** Persistent refresh-retention notices; retrying saves locally without sending a chat request. */
export function RetentionNotices({ chatStatus, onRetryChat }: { chatStatus: RetentionStatus; onRetryChat?: () => void }) {
  const { retentionStatus: planStatus, retrySave: onRetryPlan } = useCoursePanel();
  const notices = [
    chatStatus === 'trimmed' ? { key: 'chat', text: 'Only recent messages are saved for refresh. Older messages may be missing after a reload.' }
      : chatStatus === 'failed' ? { key: 'chat', text: 'Your browser couldn’t save the latest conversation. You can continue, but refreshing may lose recent messages.', retry: onRetryChat } : null,
    planStatus === 'failed' ? { key: 'plan', text: 'Your latest plan changes couldn’t be saved. Refreshing may restore an older plan. Keep this page open or export your plan.', retry: onRetryPlan } : null,
  ].filter((notice) => notice !== null);
  if (!notices.length) return null;
  return <div role="status" aria-live="polite" className="relative rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950">
    {notices.map((notice) => <div key={notice.key} className="flex items-center justify-between gap-3">
      <p>{notice.text}</p>
      {notice.retry && <button type="button" onClick={notice.retry} className="shrink-0 rounded-full border border-amber-300 bg-white px-2 py-1" aria-label={`Retry saving ${notice.key === 'chat' ? 'conversation' : 'plan'}`}>Retry saving</button>}
    </div>)}
  </div>;
}
