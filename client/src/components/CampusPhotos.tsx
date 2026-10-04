import { useReducedMotion } from 'framer-motion';
import { SCENES, type Scene } from '../chat/scenes';

const FADE = 'opacity 1s ease-out';

/**
 * Every campus photo stacked in one frame, crossfading to `active`. All of them stay
 * mounted so they load once up front and a switch never waits on the network.
 */
export function CampusPhotos({ active }: { active: Scene }) {
  const reduceMotion = useReducedMotion();

  return (
    <div className="absolute inset-0 bg-gburg-blue">
      {SCENES.map((scene, index) => {
        const isActive = scene.id === active.id;
        return (
          <img
            key={scene.id}
            src={scene.src}
            alt={isActive ? scene.alt : ''}
            aria-hidden={!isActive}
            decoding="async"
            fetchPriority={index === 0 ? 'high' : 'low'}
            className="absolute inset-0 h-full w-full object-cover"
            style={{
              objectPosition: scene.position,
              opacity: isActive ? 1 : 0,
              // Slow push-in on the active photo. A hidden one resets its zoom only after
              // it has faded out, so the reset is never visible.
              transform: isActive && !reduceMotion ? 'scale(1.04)' : 'scale(1)',
              transition: reduceMotion
                ? 'none'
                : isActive
                  ? `${FADE}, transform 9s ease-out`
                  : `${FADE}, transform 0s 1s`,
            }}
          />
        );
      })}

      {/* Keeps the prompt chips and caption readable over bright photos. */}
      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
    </div>
  );
}
