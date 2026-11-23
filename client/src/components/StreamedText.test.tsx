// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StreamedText } from './StreamedText';

beforeEach(() => {
  // The word-by-word reveal only matters for the streaming case; these tests want the
  // full markdown present synchronously.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)', media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});
afterEach(cleanup);

describe('StreamedText links (search_knowledge citations)', () => {
  const url = 'https://www.gettysburg.edu/academics/all-programs/finance';

  it('renders the URL itself as the link text, underlined and in the brand blue', () => {
    render(<StreamedText content={`[${url}](${url})`} />);
    const link = screen.getByRole('link', { name: url }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(url);
    expect(link.className).toContain('underline');
    expect(link.className).toContain('text-gburg-blue');
  });

  // Each word of ordinary body text is wrapped in its own `inline-block` span (for the
  // per-word fade/rise animation) -- CSS text-decoration does not propagate through an
  // atomic inline-level box, so an underline on an ancestor `<a>` would never actually
  // render under text wrapped that way. The link's own text must bypass that wrapping.
  it('does not wrap the link text in the word-fade inline-block spans that would hide its underline', () => {
    render(<StreamedText content={`See [${url}](${url}) for more.`} />);
    const link = screen.getByRole('link', { name: url });
    expect(link.querySelector('.inline-block')).toBeNull();
  });

  it('still wraps ordinary body text word-by-word for the fade animation', () => {
    render(<StreamedText content="Plain reply text." />);
    expect(screen.getByText('Plain').className).toContain('inline-block');
  });
});
