import { Fragment } from 'react';
import { motion } from 'framer-motion';

const FADE_DURATION_S = 0.28;

/**
 * Renders assistant text, fading in each new word as it streams in. Words already on
 * screen keep their position in the list, so only the newly arrived ones animate.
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
          <motion.span
          aria-hidden="true"
          initial={{ opacity: 0, y: 4, filter: 'blur(3px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: FADE_DURATION_S, ease: [0.22, 1, 0.36, 1] }}
          className="inline-block max-w-full [overflow-wrap:anywhere]"
          >
            {word}
          </motion.span>
        </Fragment>
      ))}
    </p>
  );
}
