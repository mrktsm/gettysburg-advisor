import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { SuggestedPrompts } from './SuggestedPrompts';

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

type WelcomeScreenProps = {
  onSelectPrompt: (prompt: string) => void;
  /** The shared composer, passed in so it can animate into the conversation view. */
  composer: ReactNode;
};

/** First screen: heading, composer, and starter prompts. */
export function WelcomeScreen({ onSelectPrompt, composer }: WelcomeScreenProps) {
  return (
    <motion.section
      key="welcome"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 0.985, filter: 'blur(7px)' }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className="absolute inset-0 flex flex-col items-center justify-center overflow-y-auto px-4 py-10 md:px-12 lg:px-24"
    >
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE_OUT }}
        className="mb-10 w-full text-center"
      >
        <h1 className="mb-3 font-serif text-4xl font-medium tracking-tight text-slate-800 lg:text-[40px]">
          Plan your path forward.
        </h1>
        <p className="font-sans text-[15px] text-slate-600">
          Ask about degree requirements, prerequisites, course options, or your next semester.
        </p>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.1, ease: EASE_OUT }}
        className="flex w-full max-w-3xl flex-col gap-4"
      >
        {composer}
        <SuggestedPrompts onSelect={onSelectPrompt} />
      </motion.div>
    </motion.section>
  );
}
