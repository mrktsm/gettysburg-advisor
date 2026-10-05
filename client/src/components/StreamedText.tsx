import { Fragment } from 'react';

/**
 * Renders assistant text, fading in each new word as it streams in. Words already on
 * screen keep their position in the list, so only the newly arrived ones animate.
 *
 * The fade is a CSS animation of opacity and position only. A blur filter on every word
 * made Firefox drop some words from the page entirely once they had faded in.
 */
export function StreamedText({ content }: { content: string }) {
  const words = content.split(/(\s+)/).filter((part) => part.trim().length > 0);

  return (
    <p
      aria-label={content}
      className="w-full break-words font-serif text-[21px] leading-[1.4] tracking-[-0.025em] text-gburg-ink [overflow-wrap:anywhere] md:text-[25px]"
    >
      {/* A real space between words, not a margin, so the gaps are the font's own. */}
      {words.map((word, index) => (
        <Fragment key={index}>
          {index > 0 && ' '}
          <span aria-hidden="true" className="animate-word-in inline-block max-w-full [overflow-wrap:anywhere]">
            {word}
          </span>
        </Fragment>
      ))}
    </p>
  );
}
