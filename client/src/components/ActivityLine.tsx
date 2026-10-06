type ActivityLineProps = {
  label: string;
};

/**
 * What the assistant is doing while there are no words yet: thinking, or waiting
 * on a tool. Helvetica rather than the reply's Mrs Eaves, so it reads as status
 * about the answer and not as part of it.
 *
 * `data-text` must match the visible text for the shimmer to clip to the glyphs.
 *
 * 17/20px Helvetica reads the same size as the reply's 21/25px Mrs Eaves, the
 * same pairing the question bubble uses. The sizes are literal rather than theme
 * steps, and `.shimmer` carries the typeface, so this holds up under a different
 * palette or type scale.
 */
export function ActivityLine({ label }: ActivityLineProps) {
  return (
    <p aria-live="polite" className="text-[17px] leading-[1.45] tracking-[-0.01em] md:text-[20px]">
      <span className="shimmer" data-text={label}>
        {label}
      </span>
    </p>
  );
}
