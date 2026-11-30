/**
 * Soft edges on scroll areas inside the app (panel bodies, the plan's course list, the course
 * card), so content that runs past an edge fades out instead of being cut off like a crop.
 *
 * Each `.scroll-fade` or `.scroll-fade-overlay` element gets `--fade-top` and `--fade-bottom`:
 * how much of a fade each edge should show, which is the distance left to scroll that way, up to
 * FADE. So an edge fades only when there's more beyond it, and the fade shrinks smoothly to
 * nothing as you reach the end rather than switching off. CSS turns the variables into a mask
 * (`.scroll-fade`) or into sticky white edges (`.scroll-fade-overlay`, for a card that is itself
 * the scroll area and so can't mask its own rounded edges).
 */
const FADE = 40;
const SELECTOR = '.scroll-fade, .scroll-fade-overlay';

function update(element: HTMLElement) {
  const below = element.scrollHeight - element.clientHeight - element.scrollTop;
  element.style.setProperty('--fade-top', `${Math.min(FADE, Math.max(0, element.scrollTop))}px`);
  // Fractional layouts can leave a sliver under a pixel at the very bottom; treat it as the end.
  element.style.setProperty('--fade-bottom', `${below < 1 ? 0 : Math.min(FADE, below)}px`);
}

export function fadeScrollEdges() {
  const watched = new WeakSet<Element>();
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const area = entry.target.closest<HTMLElement>(SELECTOR);
      if (area) update(area);
    }
  });

  // Content can grow without the area itself resizing (a row expanding, a reply streaming in),
  // so each area's children are watched too, and the set is refreshed whenever the page changes.
  const scan = () => {
    document.querySelectorAll<HTMLElement>(SELECTOR).forEach((area) => {
      for (const element of [area, ...Array.from(area.children)]) {
        if (watched.has(element)) continue;
        watched.add(element);
        resize.observe(element);
      }
      update(area);
    });
  };

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  }).observe(document.body, { childList: true, subtree: true });

  document.addEventListener(
    'scroll',
    (event) => {
      if (event.target instanceof HTMLElement && event.target.matches(SELECTOR)) update(event.target);
    },
    { capture: true, passive: true },
  );
  scan();
}
