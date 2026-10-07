import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * How long the reply takes to catch up to what has arrived. The model answers in
 * a handful of bursts a few hundred milliseconds apart, so without this the words
 * all mount at once and fade as a block instead of running on.
 *
 * It is a catch-up window rather than a fixed speed: the further behind the text
 * falls the faster it reveals, so a long answer never trails its own stream.
 */
const CATCH_UP_MS = 450;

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
 * the words that just arrived mount and fade.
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

/** Text inside code keeps its spacing, so it is left unsplit. */
const components: Components = {
  p: ({ children }) => <p className="mb-3 last:mb-0">{fadeWords(children)}</p>,

  strong: ({ children }) => <strong className="font-semibold text-text">{fadeWords(children)}</strong>,
  em: ({ children }) => <em className="italic">{fadeWords(children)}</em>,

  ul: ({ children }) => <ul className="mb-3 list-disc pl-5 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-3 list-decimal pl-5 last:mb-0">{children}</ol>,
  li: ({ children }) => (
    <li className="mb-1 last:mb-0 [&>ul]:mt-1 [&>ul]:mb-0">{fadeWords(children)}</li>
  ),

  h1: ({ children }) => <h2 className="mb-1.5 mt-4 font-semibold text-text first:mt-0">{fadeWords(children)}</h2>,
  h2: ({ children }) => <h3 className="mb-1.5 mt-4 font-semibold text-text first:mt-0">{fadeWords(children)}</h3>,
  h3: ({ children }) => <h4 className="mb-1.5 mt-4 font-semibold text-text first:mt-0">{fadeWords(children)}</h4>,
  h4: ({ children }) => <h5 className="mb-1.5 mt-4 font-semibold text-text first:mt-0">{fadeWords(children)}</h5>,

  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
      {fadeWords(children)}
    </a>
  ),

  code: ({ children }) => (
    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="mb-3 overflow-x-auto rounded-lg bg-slate-50 p-3 last:mb-0">{children}</pre>
  ),

  blockquote: ({ children }) => (
    <blockquote className="mb-3 border-l-2 border-border pl-3 italic last:mb-0">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-t border-border" />,

  // Section times and seats arrive as tables; on a phone they scroll sideways
  // rather than forcing the whole page wider.
  table: ({ children }) => (
    <div className="mb-3 max-w-full overflow-x-auto last:mb-0">
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-border px-2 py-1 text-left font-semibold text-text">{fadeWords(children)}</th>
  ),
  td: ({ children }) => <td className="border-b border-border px-2 py-1 align-top">{fadeWords(children)}</td>,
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
 * Closes emphasis a half-streamed reply hasn't closed yet, so `**Instructor`
 * reads as bold rather than flashing its asterisks until the rest arrives, and
 * turns the line breaks the model writes as HTML into something renderable.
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
export function StreamedText({ content }: { content: string }) {
  const revealed = useRevealed(content);

  return (
    <div className="w-full break-words text-[14px] leading-7 text-slate-700 [overflow-wrap:anywhere]">
      <Markdown remarkPlugins={remarkPlugins} components={components}>
        {prepareMarkdown(revealed)}
      </Markdown>
    </div>
  );
}
