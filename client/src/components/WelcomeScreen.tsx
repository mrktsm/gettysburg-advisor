import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Upload, UserRound } from 'lucide-react';
import { ADVANCE_EVERY_MS, SCENES, sceneFor } from '../chat/scenes';
import { parseIntakeExport } from '../session/intake';
import type { ProfileSeed } from '../session/intake';
import { CampusPhotos, SLIDE_TRANSITION } from './CampusPhotos';
import { useCarousel } from './useCarousel';
import { ActionTooltip } from './ActionTooltip';

/** Wait this long after the last keystroke before matching a photo to what's typed. */
const TYPING_SETTLE_MS = 350;

/** An exported intake file is always tiny (five short fields) — this is
 * just a sanity cap so an unrelated, very large file can't cause a
 * noticeable stall reading/parsing it. */
const MAX_UPLOAD_BYTES = 256 * 1024;

/**
 * The term students are planning for: spring registration runs in the fall semester,
 * fall registration in the spring, so August through December looks ahead to spring.
 */
function upcomingTerm(today = new Date()) {
  return today.getMonth() >= 7 ? 'spring' : 'fall';
}

/**
 * Wash the current photo across the page behind the carousel. Off: a
 * plain light-gray panel, so the carousel is the only image.
 */
const PHOTO_BACKGROUND = false;

type WelcomeScreenProps = {
  /** What's in the composer, so the carousel can follow the question being typed. */
  input: string;
  /**
   * Renders the shared composer, passed in so it can animate into the conversation view.
   * Called with the current photo's example question, which pressing send on an empty
   * composer asks.
   */
  renderComposer: (example: string) => ReactNode;
  /** Called with the parsed seed once a picked file passes shape-checking
   * (spec-1-7) — the caller opens the intake board pre-filled from it. */
  onResumeFromFile: (seed: ProfileSeed) => void;
  /** "Complete your profile" — opens the intake board directly, without
   * requiring a typed question first. */
  onStartIntake: () => void;
};

const controlClass =
  'flex h-14 w-14 items-center justify-center rounded-full border border-black/[0.03] bg-[#f3f3f3] text-gburg-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors hover:bg-[#e9e9e9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gburg-blue';

/**
 * First screen: a big greeting, then a photo carousel with
 * the composer floating on top of it and playback controls underneath.
 */
export function WelcomeScreen({ input, renderComposer, onResumeFromFile, onStartIntake }: WelcomeScreenProps) {
  const reduceMotion = useReducedMotion();
  const carousel = useCarousel(SCENES.length);
  const { current, goTo, step } = carousel;
  const [userPaused, setUserPaused] = useState(false);
  const scene = SCENES[current];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // True while a picked file is being read/parsed — disables the trigger so
  // a rapid second pick can't race the first one's `await file.text()`.
  const [parsing, setParsing] = useState(false);

  // Picking a file parses it entirely client-side (AD-18 — no network
  // request for this step) against the same shape Story 1.6 emails out. A
  // bad file shows a plain-language rejection and leaves the student here;
  // a good one hands the parsed seed up so the caller can open the intake
  // board pre-filled from it.
  const handleFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Always clear the input's own value — otherwise picking the same
    // (still-bad) file twice in a row wouldn't fire `onChange` again.
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("That file is too large to be an exported intake file — pick the one you were emailed.");
      return;
    }
    setParsing(true);
    try {
      const seed = parseIntakeExport(await file.text());
      setUploadError(null);
      onResumeFromFile(seed);
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : 'That file could not be read.');
    } finally {
      setParsing(false);
    }
  };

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
      className="soft-scroll absolute inset-0 overflow-y-auto"
    >
      <div className="relative isolate flex min-h-full flex-col bg-white pb-10 md:px-10">
        {/* Setting up a profile is optional, so it waits quietly in the corner instead of
            competing with the question box. */}
        <div className="animate-hero-fade absolute right-4 top-4 z-30 flex flex-col items-end gap-1 [animation-delay:300ms]">
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleFileChosen}
            />
            <ActionTooltip
              label={parsing ? 'Reading file…' : 'Upload profile'}
              aria-label={parsing ? 'Reading file…' : 'Upload profile'}
              onClick={() => fileInputRef.current?.click()}
              disabled={parsing}
              className="welcome-corner-upload"
            >
              <Upload aria-hidden="true" />
            </ActionTooltip>
            <button type="button" onClick={onStartIntake} className="welcome-corner-profile">
              <UserRound aria-hidden="true" />
              Set up profile
            </button>
          </div>
          {uploadError && (
            <p role="alert" className="max-w-[320px] px-2 text-right font-ui text-[13px] text-red-700">
              {uploadError}
            </p>
          )}
        </div>
        {/* The current photo, blown up and washed out across the whole panel. It fades on the
            slide's own timing, so it changes with the card instead of trailing behind. */}
        {PHOTO_BACKGROUND && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit] bg-[#fbf9f6]">
            <div className="absolute -left-[12%] -top-[16%] h-[132%] w-[124%] opacity-10">
              {SCENES.map((candidate) => (
                <img
                  key={candidate.id}
                  src={candidate.src}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                  style={{
                    opacity: candidate.id === scene.id ? 1 : 0,
                    transition: reduceMotion ? 'none' : `opacity ${SLIDE_TRANSITION}`,
                  }}
                />
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-1 flex-col items-center justify-center pt-[104px] md:pt-36">
          {/* On phones the photo runs edge to edge; only the text keeps a 32px margin. */}
          <div className="mb-[60px] flex w-full max-w-[688px] flex-col items-center gap-3 px-8 text-center md:mb-12 md:gap-4 md:px-0">
            {/* Both lines stay unbroken on phones. The shorter mobile subtitle gives
                Gettysburg room without shrinking the text excessively. */}
            <h1 className="animate-hero-fade whitespace-nowrap font-serif text-[clamp(24px,8.4vw,40px)] font-normal leading-[1.15] tracking-[-0.035em] text-gburg-ink [animation-delay:60ms] md:text-[64px] lg:text-[72px]">
              Ready for {upcomingTerm()}?
            </h1>
            <p className="animate-hero-fade max-w-[500px] whitespace-nowrap font-ui text-[clamp(14px,4vw,18px)] leading-[1.5] text-gburg-ink/65 [animation-delay:220ms] md:text-[20px]">
              <span className="sm:hidden">Plan your Gettysburg semester.</span>
              <span className="hidden sm:inline">Find courses. Plan your semester at Gettysburg.</span>
            </p>
          </div>

          {/* On wide screens the photo takes a little over half the window, as on America.gov, so
              it runs past the bottom of the first screen: the question box and the top of the
              photo are what you see, and its lower corners and the controls wait for a scroll. */}
          <div className="relative w-full max-w-[688px] lg:max-w-[min(56vw,920px)]">
            <div className="animate-hero-fade absolute inset-x-3 top-3 z-20 [animation-delay:400ms]">
              {renderComposer(scene.example)}
            </div>

            <div className="animate-hero-fade [animation-delay:560ms]">
              <CampusPhotos {...carousel} onSwipe={step} />
            </div>

            {/* Own layer above the photo: the photo's long shadow reaches down here,
                and without z-index it painted over the buttons once their fade-in ended, turning them
                grey. Fading in with the photo also keeps the panel around them from darkening late. */}
            <div className="animate-hero-fade relative z-20 mt-10 flex items-center justify-center gap-2.5 [animation-delay:560ms]">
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
