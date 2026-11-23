import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CourseLinksContext } from '../chat/courseLinks';
import { CoursePanelContext } from '../chat/coursePanel';
import { apiFetch } from '../lib/apiFetch';
import type { CourseCardData } from '../types/course';

/** A native button styled as a link: opening details is an in-page action. */
export function CourseLink({ code, term, children }: {
  code: string;
  term?: string;
  children: ReactNode;
}) {
  const courses = useContext(CourseLinksContext);
  const panel = useContext(CoursePanelContext);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState<CourseCardData[]>([]);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const known = courses.filter((course) => course.code === code && (!term || course.term.toLowerCase() === term.toLowerCase()));
  const available = known.length ? known : loaded;
  const expanded = available.some((course) => course.id === panel?.openId);

  async function open(anchor: HTMLButtonElement) {
    if (!panel || request.current) return;
    setError('');
    if (available.length) {
      panel.open(available[0], available, anchor);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const params = new URLSearchParams({ code, ...(term && { term }) });
      const response = await apiFetch(`/courses/cards?${params}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 404) {
        setError(`No course details found for ${code}${term ? ` in ${term}` : ''}.`);
        return;
      }
      if (!response.ok) throw new Error('lookup failed');
      const result: { cards: CourseCardData[] } = await response.json();
      if (controller.signal.aborted) return;
      if (!result.cards.length) throw new Error('empty lookup');
      setLoaded(result.cards);
      panel.open(result.cards[0], result.cards, anchor);
    } catch {
      if (!controller.signal.aborted) setError(`Couldn’t load ${code}. Select the course to try again.`);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  if (!panel) return children;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-label={`View details for ${code}${term ? ` in ${term}` : ''}`}
        aria-busy={loading}
        disabled={loading}
        onClick={(event) => { void open(event.currentTarget); }}
        className="inline cursor-pointer rounded-sm text-gburg-blue underline decoration-dotted decoration-1 underline-offset-[4px] [text-decoration-skip-ink:none] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait disabled:opacity-60"
      >
        {children}
      </button>
      {loading && <span role="status" className="sr-only">Loading {code} details…</span>}
      {error && <span role="alert" className="ml-1 font-sans text-sm text-red-800">{error}</span>}
    </>
  );
}
