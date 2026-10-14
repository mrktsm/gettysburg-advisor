import { useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { SCENES } from '../chat/scenes';
import { cn } from '../lib/utils';

/** The slide motion; the page background behind the carousel fades on the same curve. */
export const SLIDE_TRANSITION = '0.7s cubic-bezier(0.22, 1, 0.36, 1)';

/** How far a swipe has to travel before it counts as one. */
const SWIPE_PX = 40;

type CampusPhotosProps = {
  current: number;
  offsets: number[];
  animate: boolean[];
  fades: number[];
  onSwipe: (direction: 1 | -1) => void;
};

/**
 * The carousel frame: every photo sits side by side in a clipped card and slides
 * sideways, as on america.gov. All of them stay mounted, so they load once up front.
 */
export function CampusPhotos({ current, offsets, animate, fades, onSwipe }: CampusPhotosProps) {
  const reduceMotion = useReducedMotion();
  const swipeStart = useRef<number | null>(null);

  return (
    <div
      onPointerDown={(event) => {
        swipeStart.current = event.clientX;
      }}
      onPointerUp={(event) => {
        if (swipeStart.current === null) return;
        const distance = event.clientX - swipeStart.current;
        swipeStart.current = null;
        if (Math.abs(distance) >= SWIPE_PX) onSwipe(distance < 0 ? 1 : -1);
      }}
      onPointerCancel={() => {
        swipeStart.current = null;
      }}
      className="relative isolate aspect-[400/493] w-full cursor-grab touch-pan-y select-none overflow-hidden rounded-[40px] bg-[#e9e9e7] shadow-[0_19px_21px_rgba(0,0,0,0.05),0_76px_38px_rgba(0,0,0,0.04),0_170px_51px_rgba(0,0,0,0.03),0_303px_60px_rgba(0,0,0,0.01)] active:cursor-grabbing sm:aspect-[3/2] md:rounded-[64px]"
    >
      {SCENES.map((scene, index) => {
        const isCurrent = index === current;
        const photo = (className: string) => (
          <img
            src={scene.src}
            alt={isCurrent ? scene.alt : ''}
            draggable={false}
            decoding="async"
            fetchPriority={index === 0 ? 'high' : 'low'}
            className={cn('absolute h-full w-full object-cover', className)}
            style={{ objectPosition: scene.position }}
          />
        );

        return (
          <div
            // A new key replays the fade-in when this photo is jumped to.
            key={`${scene.id}-${fades[index]}`}
            aria-hidden={!isCurrent}
            className={cn(
              'absolute inset-0 overflow-hidden',
              // Stays on, so it runs only when the key remounts the photo, never mid-slide.
              fades[index] > 0 && !reduceMotion && 'animate-photo-in',
            )}
            style={{
              transform: `translateX(${offsets[index] * 100}%)`,
              transition: animate[index] && !reduceMotion ? `transform ${SLIDE_TRANSITION}` : 'none',
              zIndex: isCurrent ? 2 : offsets[index] === 0 ? 1 : 0,
            }}
          >
            {scene.belowComposer ? (
              <>
                {/* Behind the composer: the same photo, blurred, so the card still reads as one image. */}
                <div aria-hidden="true" className="absolute inset-0 scale-110 blur-2xl">
                  {photo('inset-0')}
                </div>
                {/* The photo itself starts just below the composer (12px inset + pill height: 108px on
                    phones, 96px wider, plus 4px), with a short fade into the blurred strip. Starting
                    any higher put the pill on the top of heads that sit near the photo's edge. */}
                <div className="absolute inset-x-0 bottom-0 top-[124px] [mask-image:linear-gradient(to_bottom,transparent,black_14px)] md:top-[112px]">
                  {photo('inset-0')}
                </div>
              </>
            ) : (
              photo('inset-0')
            )}
          </div>
        );
      })}
    </div>
  );
}
