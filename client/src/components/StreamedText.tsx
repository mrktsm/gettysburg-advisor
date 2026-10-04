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
      className="w-full break-words font-serif text-[20px] leading-[1.5] tracking-[-0.01em] text-gburg-ink [overflow-wrap:anywhere] md:text-[22px]"
    >
      {words.map((word, index) => (
        <motion.span
          key={index}
          aria-hidden="true"
          initial={{ opacity: 0, y: 4, filter: 'blur(3px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: FADE_DURATION_S, ease: [0.22, 1, 0.36, 1] }}
          className="mr-[0.25em] inline-block max-w-full [overflow-wrap:anywhere]"
        >
          {word}
        </motion.span>
      ))}
    </p>
  );
}
