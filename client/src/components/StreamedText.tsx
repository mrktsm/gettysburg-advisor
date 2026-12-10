import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { courseLinks, CourseLinksContext } from '../chat/courseLinks';
import type { CourseCardData } from '../types/course';
import { CourseLink } from './CourseLink';

/**
 * How long the reply takes to catch up to what has arrived. The model answers in
 * a handful of bursts a few hundred milliseconds apart, so without this the words
 * all mount at once and fade as a block instead of running on.
 *
 * It is a catch-up window rather than a fixed speed: the further behind the text
 * falls the faster it reveals, so a long answer never trails its own stream.
 */
const CATCH_UP_MS = 450;
const COURSE_MARKDOWN_LINK = /\[[^\]\n]+\]\(#course\?[^)\s]+\)/g;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Reveals `full` a few words at a time, on whole-word boundaries. */
function useRevealed(full: string) {
  const [shown, setShown] = useState('');
  const target = useRef(full);

  useEffect(() => {
    target.current = full;
  }, [full]);

  useEffect(() => {
    if (prefersReducedMotion()) return;

    let frame = 0;
    let previous = performance.now();

    const step = (now: number) => {
      const elapsed = now - previous;
      previous = now;

      setShown((current) => {
        const text = target.current;
        // A retry or a new reply replaces the text rather than extending it.
        if (!text.startsWith(current)) return text;
        if (current.length >= text.length) return current;

        const remaining = text.length - current.length;
        let next = Math.min(
          text.length,
          current.length + Math.max(1, Math.round((elapsed * remaining) / CATCH_UP_MS)),
        );
        // Finish the word that lands on, so words appear whole. Extending forward
        // rather than trimming back is what guarantees progress: trimming can undo
        // a small step entirely and stall the reveal.
        while (next < text.length && !/\s/.test(text[next])) next += 1;

        // Reveal links atomically once they arrive so partial link syntax stays off screen.
        for (const match of text.matchAll(COURSE_MARKDOWN_LINK)) {
          const start = match.index ?? 0;
          const end = start + match[0].length;
          if (start < next && next < end) {
            next = end;
            break;
          }
        }
        return text.slice(0, next);
      });

      frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, []);

  return prefersReducedMotion() ? full : shown;
}

/**
 * Wraps each word in a span so new ones fade in as they stream.
 *
 * The keys are what make it work: a word keeps its index as the reply grows, so
 * React reuses its DOM node and leaves its finished animation alone, and only
 * the words that just arrived mount and fade. Without stable keys the whole
 * reply remounts on every chunk and fades as one block.
 *
 * Only string children are touched, so markdown elements pass through untouched
 * and each handles its own text.
 */
function fadeWords(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child !== 'string') return child;

    return child
      .split(/(\s+)/)
      .filter(Boolean)
      .map((part, index) => {
        if (/^\s+$/.test(part)) {
          return part.includes(LINE_BREAK) ? <br key={index} /> : part;
        }
        return (
          <span key={index} className="animate-word-in inline-block">
            {part}
          </span>
        );
      });
  });
}

function isWikipedia(href?: string) {
  try {
    return new URL(href ?? '').hostname.endsWith('wikipedia.org');
  } catch {
    return false;
  }
}

/**
 * Replies are set in Libre Baskerville, with its real italic for emphasis.
 * Headings and table labels switch to DM Sans in a heavier weight for hierarchy.
 *
 * Text inside code keeps its spacing, so it is left unsplit.
 */
const components: Components = {
  p: ({ children }) => <p className="mb-[0.7em] last:mb-0">{fadeWords(children)}</p>,

  strong: ({ children }) => <strong className="font-bold">{fadeWords(children)}</strong>,
  em: ({ children }) => <em className="italic">{fadeWords(children)}</em>,

  ul: ({ children }) => <ul className="mb-[0.7em] list-disc pl-[1.1em] last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-[0.7em] list-decimal pl-[1.2em] last:mb-0">{children}</ol>,
  li: ({ children }) => (
    <li className="mb-[0.25em] last:mb-0 [&>ul]:mt-[0.25em] [&>ul]:mb-0">{fadeWords(children)}</li>
  ),

  h1: ({ children }) => <h2 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.84em] first:mt-0">{fadeWords(children)}</h2>,
  h2: ({ children }) => <h3 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.84em] first:mt-0">{fadeWords(children)}</h3>,
  h3: ({ children }) => <h4 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.8em] first:mt-0">{fadeWords(children)}</h4>,
  h4: ({ children }) => <h5 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.8em] first:mt-0">{fadeWords(children)}</h5>,

  a: ({ href, children }) => {
    if (href?.startsWith('#course?')) {
      const params = new URLSearchParams(href.slice('#course?'.length));
      return <CourseLink key={`${params.get('code')}:${params.get('term')}`} code={params.get('code') ?? ''} term={params.get('term') ?? undefined}>{children}</CourseLink>;
    }
    // Wikipedia sources render as a small citation chip, the way chat assistants cite a site.
    if (isWikipedia(href)) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={Children.toArray(children).join('')}
          className="mx-[0.15em] inline-flex items-center rounded-full bg-current/[0.08] px-[0.6em] py-[0.05em] align-baseline font-sans text-[0.7em] font-medium no-underline transition-colors hover:bg-current/[0.16]"
        >
          Wikipedia
        </a>
      );
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-gburg-blue underline decoration-1 underline-offset-[3px] break-all"
      >
        {children}
      </a>
    );
  },

  code: ({ children }) => (
    <code className="rounded bg-current/[0.07] px-[0.3em] py-[0.1em] font-mono text-[0.78em]">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="mb-[0.7em] overflow-x-auto rounded-lg bg-current/[0.05] p-3 last:mb-0">{children}</pre>
  ),

  blockquote: ({ children }) => (
    <blockquote className="mb-[0.7em] border-l-2 border-current/20 pl-3 italic last:mb-0">{children}</blockquote>
  ),
  hr: () => <hr className="my-[1em] border-t border-current/15" />,

  // Section times and seats arrive as tables; on a phone they scroll sideways
  // rather than forcing the whole page wider.
  table: ({ children }) => (
    <div className="mb-[0.7em] max-w-full overflow-x-auto last:mb-0">
      <table className="w-full border-collapse text-[0.74em]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-current/20 px-2 py-1 text-left font-sans font-semibold">{fadeWords(children)}</th>
  ),
  td: ({ children }) => <td className="border-b border-current/10 px-2 py-1 align-top">{fadeWords(children)}</td>,
};

/** Plugins are module constants so the markdown processor isn't rebuilt each render. */
const remarkPlugins = [remarkGfm];

/**
 * Stands in for a `<br>` between the markdown and the rendered output. Raw HTML
 * stays disabled, so the tag itself would show as literal text; a character the
 * markdown parser treats as whitespace survives the trip to `fadeWords`, which
 * turns it back into a break. It is also legal inside a table cell, where a real
 * newline would end the row.
 */
const LINE_BREAK = '\u2028';

/**
 * Closes emphasis a half-streamed reply hasn't closed yet, so `*Instructor`
 * reads as emphasis rather than flashing its asterisks until the rest arrives,
 * and turns the line breaks the model writes as HTML into something renderable.
 */
function prepareMarkdown(text: string) {
  let out = text.replace(/<br\s*\/?>/gi, LINE_BREAK);

  // A lone trailing `*` is the start of `**`, not emphasis of its own.
  if (/(^|[^*])\*$/.test(out)) out = out.slice(0, -1);

  if ((out.match(/\*\*/g) ?? []).length % 2) {
    out = out.endsWith('**') ? out.slice(0, -2) : `${out}**`;
  }
  if ((out.match(/`/g) ?? []).length % 2) out = `${out}\``;

  return out;
}

/**
 * An assistant reply: markdown, with each new word fading in as it streams.
 *
 * Raw HTML is not enabled, so nothing in a reply can inject markup.
 */
export function StreamedText({ content, courses = [], term }: { content: string; courses?: CourseCardData[]; term?: string }) {
  const revealed = useRevealed(content);

  return (
    <div className="w-full break-words font-serif text-[17px] leading-[1.7] tracking-normal text-gburg-ink [overflow-wrap:anywhere] md:text-[18px]">
      <CourseLinksContext.Provider value={courses}>
        <Markdown remarkPlugins={remarkPlugins} rehypePlugins={[[courseLinks, { term }]]} components={components}>
          {prepareMarkdown(revealed)}
        </Markdown>
      </CourseLinksContext.Provider>
    </div>
  );
}
