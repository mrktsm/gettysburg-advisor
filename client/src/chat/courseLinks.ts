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
// Catalog subject abbreviations also recognize title/lowercase prose without
// interpreting ordinary phrases such as "Chapter 200" as course references.
const SUBJECTS = 'AFS ANTH ARB ARTH ARTS AS AST BIO BMB BUS CHEM CHN CIMS CLA COMM CS CWES DS ECON EDUC ENG ES FREN FYS FYS-DS FYS-W GEOG GER GRK GS HBRW HIST HS IA IAC IDS IGS ITAL JPN LANG LAS LAT LAW MATH MGT MUSIC MUS_CLAS MUS_ENS OMS PHIL PHP PHY POL PORT PP PSYCH REL RUS SOC SPAN SPCH SYS THA WGS WW'
  .split(' ').sort((a, b) => b.length - a.length).join('|');
const REFERENCE = new RegExp(
  `\\b((?:Fall|Spring|Summer|Winter)\\s*,?\\s*20\\d{2})\\b|\\b(${SUBJECTS})[ \\t\\u00a0-]*(\\d{1,3}[a-z]?)\\b|\\b(\\d{1,3}[a-z]?)\\b`,
  'gi',
);
const LIST_SEPARATOR = /^\s*(?:,\s*(?:(?:and|or)\s+)?|(?:and|or)\s+)$/i;
const INLINE = new Set(['strong', 'em', 'span', 'del']);

export function lastCourseTerm(text: string): string | undefined {
  return text.match(TERM)?.at(-1)?.replace(/,\s*/, ' ');
}

export function courseLinkHref(code: string, term?: string) {
  const params = new URLSearchParams({ code, ...(term && { term }) });
  return `#course?${params}`;
}

export function courseLinks(options: { term?: string }) {
  return (tree: Node) => {
    let term = options.term;
    let subject: string | undefined;
    let gap = '';
    function visit(node: Node) {
      if (['a', 'code', 'pre', 'script', 'style'].includes(node.tagName ?? '')) {
        subject = undefined;
        gap = '';
        return;
      }
      if (!node.children) return;
      const block = !INLINE.has(node.tagName ?? '');
      if (block) { subject = undefined; gap = ''; }
      node.children = node.children.flatMap((child): Node[] => {
        if (child.type !== 'text' || !child.value) {
          visit(child);
          return [child];
        }
        const text = child.value;
        const parts: Node[] = [];
        let start = 0;
        let scanned = 0;
        for (const match of text.matchAll(REFERENCE)) {
          const index = match.index ?? 0;
          const end = index + match[0].length;
          gap += text.slice(scanned, index);
          scanned = end;
          if (match[1]) {
            term = match[1].replace(/,\s*/, ' ');
            subject = undefined;
            gap = '';
            continue;
          }
          const next = text.slice(end);
          // Levels and ranges name categories, not an individual course.
          const category = /^\s*(?:[-–—]\s*(?:\d|(?:or|and|level)\b)|level\b)/i.test(next);
          const number = match[3] ?? match[4];
          const fullSubject = match[2]?.toUpperCase();
          const inherited = subject && LIST_SEPARATOR.test(gap) ? subject : undefined;
          subject = category ? undefined : fullSubject ?? inherited;
          gap = '';
          if (!subject) continue;
          const code = `${subject} ${number.toUpperCase()}`;
          parts.push({ type: 'text', value: text.slice(start, index) });
          parts.push({
            type: 'element', tagName: 'a', properties: { href: courseLinkHref(code, term) },
            children: [{ type: 'text', value: match[0] }],
          });
          start = end;
        }
        gap += text.slice(scanned);
        parts.push({ type: 'text', value: text.slice(start) });
        return parts;
      });
      if (block) { subject = undefined; gap = ''; }
    }
    visit(tree);
  };
}
