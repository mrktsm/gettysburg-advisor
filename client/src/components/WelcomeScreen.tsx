import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { ADVANCE_EVERY_MS, SCENES, sceneFor } from '../chat/scenes';
import { CampusPhotos } from './CampusPhotos';
import { useCarousel } from './useCarousel';

/** Wait this long after the last keystroke before matching a photo to what's typed. */
const TYPING_SETTLE_MS = 350;

type WelcomeScreenProps = {
  /** What's in the composer, so the carousel can follow the question being typed. */
  input: string;
  /**
   * Renders the shared composer, passed in so it can animate into the conversation view.
   * Called with the current photo's example question, for the placeholder.
   */
  renderComposer: (placeholder: string) => ReactNode;
};

const controlClass =
  'flex h-14 w-14 items-center justify-center rounded-full border border-black/[0.03] bg-[#f3f3f3] text-gburg-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors hover:bg-[#e9e9e9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gburg-blue';

/**
 * First screen, laid out like america.gov: a big greeting, then a photo carousel with
 * the composer floating on top of it and playback controls underneath.
 */
export function WelcomeScreen({ input, renderComposer }: WelcomeScreenProps) {
  const reduceMotion = useReducedMotion();
  const carousel = useCarousel(SCENES.length);
  const { current, goTo, step } = carousel;
  const [userPaused, setUserPaused] = useState(false);
  const scene = SCENES[current];

  // Once typing settles, bring up the photo that matches the question, if any.
  useEffect(() => {
    const timer = setTimeout(() => {
      const match = sceneFor(input);
      if (match) goTo(SCENES.indexOf(match));
    }, TYPING_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [input, goTo]);

  // Hold still while the student is typing, or after they press pause.
  const playing = !userPaused && !reduceMotion && !input.trim();
  useEffect(() => {
    if (!playing) return;
    // Restarts on every change of photo, so a manual step gets a full turn too.
    const timer = setTimeout(() => step(1), ADVANCE_EVERY_MS);
    return () => clearTimeout(timer);
  }, [playing, current, step]);

  return (
    <motion.section
      key="welcome"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 0.985, filter: 'blur(7px)' }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className="absolute inset-0 overflow-y-auto p-2 md:p-8"
    >
      <div className="relative isolate flex min-h-full flex-col rounded-[40px] px-4 pb-10 md:rounded-[48px] md:px-10">
        {/* The current photo, blown up and washed out across the whole panel, as on america.gov. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit] bg-[#fbf9f6]">
          <div className="absolute -left-[12%] -top-[16%] h-[132%] w-[124%] opacity-10">
            {SCENES.map((candidate) => (
              <img
                key={candidate.id}
                src={candidate.src}
                alt=""
                className="absolute inset-0 h-full w-full object-cover transition-opacity duration-700"
                style={{ opacity: candidate.id === scene.id ? 1 : 0 }}
              />
            ))}
          </div>
        </div>

        <header className="flex items-center gap-3 pt-6 md:pt-10">
          <span className="font-sans text-[19px] tracking-[-0.04em] text-gburg-blue md:text-[22px]">Gettysburg College</span>
          <span aria-hidden="true" className="h-5 w-px bg-gburg-blue/25" />
          <span className="font-serif text-[21px] tracking-[-0.02em] text-[#3a3a3a] md:text-[24px]">Course Advisor</span>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center pt-12 md:pt-16">
          <div className="mb-10 flex flex-col items-center gap-4 text-center md:mb-12 md:gap-5">
            <h1 className="animate-hero-fade font-sans text-[clamp(40px,11vw,48px)] leading-none tracking-[-0.054em] text-gburg-ink [animation-delay:60ms] md:text-[80px] lg:text-[96px]">
              Hello, Gettysburg.
            </h1>
            <p className="animate-hero-fade max-w-2xl font-serif text-[24px] leading-[1.15] tracking-[-0.03em] text-[#3a3a3a] [animation-delay:220ms] md:text-[30px]">
              Whatever you need to plan your degree, start here.
            </p>
          </div>

          <div className="relative w-full max-w-[688px]">
            <div className="animate-hero-fade absolute inset-x-3 top-3 z-20 [animation-delay:400ms]">
              {renderComposer(`Try ‘${scene.example}’`)}
            </div>

            <div className="animate-hero-fade [animation-delay:560ms]">
              <CampusPhotos {...carousel} onSwipe={step} />
            </div>

            <div className="animate-hero-fade mt-10 flex items-center justify-center gap-2.5 [animation-delay:320ms]">
              <button type="button" aria-label="Previous photo" onClick={() => step(-1)} className={controlClass}>
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label={userPaused ? 'Play slideshow' : 'Pause slideshow'}
                onClick={() => setUserPaused((paused) => !paused)}
                className={controlClass}
              >
                {userPaused ? <Play className="h-5 w-5 fill-current" /> : <Pause className="h-5 w-5 fill-current" />}
              </button>
              <button type="button" aria-label="Next photo" onClick={() => step(1)} className={controlClass}>
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
