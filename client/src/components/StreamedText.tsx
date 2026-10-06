import type { Components } from 'react-markdown';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { visit } from 'unist-util-visit';
import type { Element, Root, RootContent } from 'hast';

/** Word spans would break the layout of preformatted text. */
const NO_WORD_SPANS = new Set(['code', 'pre']);

/**
 * Wraps each word in a span so new ones can fade in as they stream.
 *
 * React reuses the DOM nodes of words that keep their position, so only the
 * words that just arrived animate. Done as a rehype plugin, after markdown is
 * parsed, so the structure (lists, tables, emphasis) survives intact.
 */
function rehypeWordFade() {
  return (tree: Root) => {
    visit(tree, 'text', (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (parent.type === 'element' && NO_WORD_SPANS.has(parent.tagName)) return;

      const parts = node.value.split(/(\s+)/).filter(Boolean);
      if (parts.length === 0) return;

      const replacement: RootContent[] = parts.map((part) =>
        /^\s+$/.test(part)
          ? { type: 'text', value: part }
          : ({
              type: 'element',
              tagName: 'span',
              properties: { className: ['animate-word-in', 'inline-block'] },
              children: [{ type: 'text', value: part }],
            } satisfies Element),
      );

      parent.children.splice(index, 1, ...replacement);
      return index + replacement.length;
    });
  };
}

/**
 * Closes emphasis a half-streamed reply hasn't closed yet, so `**Instructor`
 * reads as bold rather than flashing its asterisks until the rest arrives.
 */
function closeDanglingMarkers(text: string) {
  let out = text;

  // A lone trailing `*` is the start of `**`, not emphasis of its own.
  if (/(^|[^*])\*$/.test(out)) out = out.slice(0, -1);

  if ((out.match(/\*\*/g) ?? []).length % 2) {
    out = out.endsWith('**') ? out.slice(0, -2) : `${out}**`;
  }
  if ((out.match(/`/g) ?? []).length % 2) out = `${out}\``;

  return out;
}

/**
 * Mrs Eaves ships in one weight, and its @font-face claims every weight so the
 * browser won't fake a bolder one, so bold and headings move to the sans, which
 * is what the brand uses for emphasis. Everything else stays in the reading face.
 *
 * Colours and rules are expressed against the current text colour rather than
 * palette tokens, so a reply renders correctly under any theme.
 */
const components: Components = {
  p: ({ children }) => <p className="mb-[0.7em] last:mb-0">{children}</p>,

  strong: ({ children }) => (
    <strong className="font-sans font-semibold text-[0.88em] tracking-[-0.015em]">{children}</strong>
  ),
  em: ({ children }) => <em className="italic">{children}</em>,

  ul: ({ children }) => <ul className="mb-[0.7em] list-disc pl-[1.1em] last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-[0.7em] list-decimal pl-[1.2em] last:mb-0">{children}</ol>,
  li: ({ children }) => <li className="mb-[0.25em] last:mb-0 [&>ul]:mt-[0.25em] [&>ul]:mb-0">{children}</li>,

  h1: ({ children }) => <h2 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.84em] first:mt-0">{children}</h2>,
  h2: ({ children }) => <h3 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.84em] first:mt-0">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.8em] first:mt-0">{children}</h4>,
  h4: ({ children }) => <h5 className="mb-[0.3em] mt-[0.9em] font-sans font-semibold text-[0.8em] first:mt-0">{children}</h5>,

  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-1 underline-offset-[3px]"
    >
      {children}
    </a>
  ),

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
    <th className="border-b border-current/20 px-2 py-1 text-left font-sans font-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-current/10 px-2 py-1 align-top">{children}</td>,
};

/**
 * An assistant reply: markdown, with each new word fading in as it streams.
 *
 * Raw HTML is not enabled, so nothing in a reply can inject markup.
 */
export function StreamedText({ content }: { content: string }) {
  return (
    <div className="w-full break-words font-serif text-[21px] leading-[1.4] tracking-[-0.025em] text-gburg-ink [overflow-wrap:anywhere] md:text-[25px]">
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeWordFade]} components={components}>
        {closeDanglingMarkers(content)}
      </Markdown>
    </div>
  );
}
