/**
 * A client-authored note (never server/LLM-generated, per AD-2) shown under an answer given with
 * no profile set — FR-1's "the answer says so plainly and offers a direct way back to intake".
 * One quiet line with a link back to the profile, not a boxed call to action: it sits under the
 * latest reply every time, so it has to stay out of the answer's way. Uploading an exported
 * profile lives in the My Profile panel and the start screen instead.
 */
export function ProfileDisclosure({
  onComplete, message,
}: {
  onComplete: () => void;
  /** Overrides the default "general answer" text — e.g. the empty-state note shown before any
   * reply exists has nothing to call "general," so it supplies its own lead-in instead. `null`
   * omits the text entirely, leaving just the link. */
  message?: string | null;
}) {
  return (
    <p className="mt-4 font-ui text-[14px] leading-snug text-gburg-gray">
      {message !== null && (
        <span>{message ?? 'General answer, not tailored to you.'} </span>
      )}
      <button
        type="button"
        onClick={onComplete}
        className="font-medium text-gburg-blue underline decoration-gburg-blue/30 underline-offset-[3px] transition-colors hover:decoration-gburg-blue focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gburg-blue"
      >
        Set up profile
      </button>
    </p>
  );
}
