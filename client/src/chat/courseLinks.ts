import { createContext } from 'react';
import type { CourseCardData } from '../types/course';

export const CourseLinksContext = createContext<CourseCardData[]>([]);

/** Link text nodes after markdown parsing, preserving lists, emphasis and tables.
 * Existing links and code are left alone, including their URLs and contents. */
type Node = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
};

const TERM = /\b(?:Fall|Spring|Summer|Winter)\s*,?\s*20\d{2}\b/gi;
const REFERENCE = /\b((?:Fall|Spring|Summer|Winter)\s*,?\s*20\d{2})\b|\b([A-Z]{2,8})[ \t\u00a0-]*(\d{2,3}[A-Z]?)\b/g;

export function lastCourseTerm(text: string): string | undefined {
  return text.match(TERM)?.at(-1)?.replace(/,\s*/, ' ');
}

export function courseLinks(options: { term?: string }) {
  return (tree: Node) => {
    let term = options.term;
    function visit(node: Node) {
      if (!node.children || ['a', 'code', 'pre', 'script', 'style'].includes(node.tagName ?? '')) return;
      node.children = node.children.flatMap((child): Node[] => {
        if (child.type !== 'text' || !child.value) {
          visit(child);
          return [child];
        }
        const text = child.value;
        const parts: Node[] = [];
        let start = 0;
        for (const match of text.matchAll(REFERENCE)) {
          if (match[1]) {
            term = match[1].replace(/,\s*/, ' ');
            continue;
          }
          // A streamed or longer identifier must not turn a prefix into a link.
          if (/[\w]/.test(text[(match.index ?? 0) + match[0].length] ?? '')) continue;
          const code = `${match[2]} ${match[3]}`;
          const params = new URLSearchParams({ code, ...(term && { term }) });
          parts.push({ type: 'text', value: text.slice(start, match.index) });
          parts.push({
            type: 'element', tagName: 'a', properties: { href: `#course?${params}` },
            children: [{ type: 'text', value: match[0] }],
          });
          start = (match.index ?? 0) + match[0].length;
        }
        parts.push({ type: 'text', value: text.slice(start) });
        return parts;
      });
    }
    visit(tree);
  };
}
