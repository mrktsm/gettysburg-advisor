import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { ROTATE_EVERY_MS, ROTATION, sceneFor } from '../chat/scenes';
import { CampusPhotos } from './CampusPhotos';
import { SuggestedPrompts } from './SuggestedPrompts';

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** Wait this long after the last keystroke before matching a photo to what's typed. */
const TYPING_SETTLE_MS = 350;

type WelcomeScreenProps = {
  /** What's in the composer, so the photo can follow the question being typed. */
  input: string;
  onSelectPrompt: (prompt: string) => void;
  /**
   * Renders the shared composer, passed in so it can animate into the conversation view.
   * Called with the current photo's example question, for the placeholder.
   */
  renderComposer: (placeholder: string) => ReactNode;
};

/** First screen: greeting, then the campus photo card with the composer floating on top. */
export function WelcomeScreen({ input, onSelectPrompt, renderComposer }: WelcomeScreenProps) {
  const reduceMotion = useReducedMotion();
  const [rotationIndex, setRotationIndex] = useState(0);
  const [previewed, setPreviewed] = useState<string | null>(null);
  const [settledInput, setSettledInput] = useState(input);

  useEffect(() => {
    const timer = setTimeout(() => setSettledInput(input), TYPING_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  // Rotate only while nothing is hovered or typed, so the photo holds still for the student.
  const paused = Boolean(reduceMotion || previewed || input.trim());
  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => setRotationIndex((index) => (index + 1) % ROTATION.length), ROTATE_EVERY_MS);
    return () => clearInterval(timer);
  }, [paused]);

  const scene =
    (previewed && sceneFor(previewed)) || sceneFor(settledInput) || ROTATION[rotationIndex];

  // When a hover ends on a photo that's in the rotation, carry on from there rather than jumping back.
  const handlePreview = (prompt: string | null) => {
    if (prompt === null) {
      const index = ROTATION.findIndex((candidate) => candidate.id === scene.id);
      if (index !== -1) setRotationIndex(index);
    }
    setPreviewed(prompt);
  };

  return (
    <motion.section
      key="welcome"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 0.985, filter: 'blur(7px)' }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className="absolute inset-0 overflow-y-auto p-2 md:p-3"
    >
      <div className="flex min-h-full flex-col rounded-[2rem] bg-gradient-to-b from-[#f7f2ec] via-[#faf8f5] to-white px-4 pb-6 md:rounded-[3rem] md:px-10 md:pb-10">
        <header className="flex items-center gap-3 pt-5 md:pt-8">
          <span className="font-sans text-[19px] tracking-[-0.04em] text-gburg-blue md:text-[22px]">Gettysburg College</span>
          <span aria-hidden="true" className="h-5 w-px bg-gburg-blue/25" />
          <span className="font-serif text-[19px] text-gburg-ink/80 md:text-[22px]">Course Advisor</span>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center py-8 md:py-10">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE_OUT }}
            className="mb-8 w-full text-center md:mb-10"
          >
            <h1 className="font-sans text-[44px] leading-[1.02] tracking-[-0.05em] text-gburg-ink sm:text-[60px] lg:text-[84px]">
              Hello, Gettysburg.
            </h1>
            <p className="mx-auto mt-4 max-w-2xl font-serif text-[22px] leading-[1.25] tracking-[-0.01em] text-[#4d4d4d] md:text-[28px]">
              Plan your path forward. Ask about requirements, prerequisites, or your next semester.
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1, ease: EASE_OUT }}
            className="relative flex h-[clamp(420px,56vh,580px)] w-full max-w-[1040px] flex-col justify-between overflow-hidden rounded-[2rem] p-3 shadow-[0_30px_60px_-30px_rgba(4,51,113,0.45)] md:rounded-[2.75rem] md:p-5"
          >
            <CampusPhotos active={scene} />

            <div className="relative flex justify-center">
              {renderComposer(`Try ‘${scene.example}’`)}
            </div>

            <div className="relative">
              <p title={scene.credit} className="mb-3 px-1 font-sans text-[13px] tracking-[-0.01em] text-white/90 [text-shadow:0_1px_8px_rgba(0,0,0,0.4)]">
                {scene.caption}
                {scene.credit && <span className="ml-2 hidden font-serif text-[13px] text-white/65 md:inline">{scene.credit}</span>}
              </p>
              <SuggestedPrompts onSelect={onSelectPrompt} onPreview={handlePreview} />
            </div>
          </motion.div>
        </div>
      </div>
    </motion.section>
  );
}
