type ActivityLineProps = {
  label: string;
};

/**
 * What the assistant is doing while there are no words yet: thinking, or waiting
 * on a tool.
 *
 * `data-text` must match the visible text for the shimmer to clip to the glyphs.
 */
export function ActivityLine({ label }: ActivityLineProps) {
  return (
    <p aria-live="polite" className="text-[14px] leading-7">
      <span className="shimmer" data-text={label}>
        {label}
      </span>
    </p>
  );
}
