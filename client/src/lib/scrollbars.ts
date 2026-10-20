/**
 * Marks a scroll container with `data-scrolling` while it scrolls and for a moment after,
 * so `.soft-scroll` can show its scrollbar only then, the way macOS overlay scrollbars behave.
 */
export function showScrollbarsWhileScrolling() {
  const timers = new WeakMap<Element, number>();
  document.addEventListener(
    'scroll',
    (event) => {
      if (!(event.target instanceof Element)) return;
      const element = event.target;
      element.setAttribute('data-scrolling', '');
      window.clearTimeout(timers.get(element));
      timers.set(element, window.setTimeout(() => element.removeAttribute('data-scrolling'), 900));
    },
    { capture: true, passive: true },
  );
}
