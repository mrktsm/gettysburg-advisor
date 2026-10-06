import { Menu } from 'lucide-react';

type SideRailProps = {
  /** Called when the menu button is pressed. Wiring comes later. */
  onMenu?: () => void;
};

/**
 * Fixed-width navy column. This step only shows the college branding.
 * The width stays 20rem so a later session list can swap in without resizing.
 */
export function SideRail({ onMenu }: SideRailProps) {
  return (
    <aside className="flex h-full w-80 shrink-0 flex-col bg-navy px-8 py-7 text-white">
      <button
        type="button"
        aria-label="Sessions"
        onClick={onMenu}
        className="mb-10 flex h-8 w-8 items-center justify-center text-white"
      >
        <Menu className="h-5 w-5" />
      </button>

      <img src="/wordmark-white.png" alt="Gettysburg College" className="w-full" />
      <hr className="mt-5 h-1 w-16 border-0 bg-orange" />
      <p className="mt-5 text-lg font-semibold text-cornflower">Course Advisor</p>
      <h1 className="mt-3 font-serif text-2xl font-normal leading-snug">Plan your path forward.</h1>
    </aside>
  );
}
