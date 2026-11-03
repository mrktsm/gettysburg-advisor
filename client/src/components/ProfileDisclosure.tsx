/**
 * A client-authored note (never server/LLM-generated, per AD-2) shown under
 * an answer given with no profile set. Static text plus a direct action back
 * to the intake board — the one thing the server does to decide this exists
 * is `get_profile` returning no profile.
 */
export function ProfileDisclosure({ onComplete }: { onComplete: () => void }) {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-black/[0.06] bg-gburg-sand/50 px-4 py-3 font-ui text-[14px] leading-snug text-gburg-gray">
      <span>This answer is general — you haven’t set up a profile yet, so it isn’t tailored to you.</span>
      <button
        type="button"
        onClick={onComplete}
        className="shrink-0 rounded-full border border-gburg-blue px-3 py-1 font-ui text-[13px] font-medium text-gburg-blue transition-colors hover:bg-gburg-blue/5"
      >
        Complete your profile
      </button>
    </div>
  );
}
