"""Prepare advising and AP/IB passages offline; refresh readable sources with --fetch."""
import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.request import urlopen
from urllib.parse import urljoin

if __package__:
    from .knowledge_records import OUTPUT, record, validate
else:
    from knowledge_records import OUTPUT, record, validate

BASE = 'https://www.gettysburg.edu/'
SOURCES = {
    'first-year-advising-registration-guide': ('First Year Advising and Registration Guide', BASE + 'experience/support/center-student-success/academic-support/first-year-advising-registration-guide'),
    'academic-advising': ('Academic Advising', BASE + 'experience/support/center-student-success/academic-support/advising'),
    'ap-exam-equivalency': ('Curriculum: AP Exam Equivalency', BASE + 'academics/curriculum/ap-exam-equivalency'),
    'ib-transfer-credit-equivalency': ('Curriculum: IB Transfer Credit Equivalency', BASE + 'academics/curriculum/ib-transfer-credit-equivalency'),
}
PASSAGES = OUTPUT / 'passages/general-curriculum/advising.jsonl'
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'}


class Node:
    def __init__(self, tag='', attrs=()):
        self.tag, self.attrs, self.children = tag, dict(attrs), []

    def text(self):
        return ' '.join(''.join(child.text() if isinstance(child, Node) else child for child in self.children).split())

    def classes(self):
        return self.attrs.get('class', '').split()

    def descendants(self, tag):
        for child in self.children:
            if isinstance(child, Node):
                if child.tag == tag:
                    yield child
                yield from child.descendants(tag)


class TreeParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node()
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag == 'br':
            node.children.append(' ')
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                break

    def handle_data(self, text):
        self.stack[-1].children.append(text)


def parse_page(html):
    """Keep body fields and accordion titles, labeling every table cell by its header."""
    parser = TreeParser()
    parser.feed(html)
    blocks = []

    def visit(node, active=False):
        classes = node.classes()
        active = active or bool({'field--name-body', 'field--name-field-body'} & set(classes))
        if 'gbc-accordion__toggle' in classes:
            blocks.append({'kind': 'heading', 'text': node.text()})
            return
        if active and node.tag == 'table':
            headers = None
            for row in node.descendants('tr'):
                cells = [c for c in row.children if isinstance(c, Node) and c.tag in {'th', 'td'}]
                if not cells:
                    continue
                if all(c.tag == 'th' for c in cells):
                    headers = [c.text() for c in cells]
                    continue
                if not headers or len(cells) != len(headers):
                    raise ValueError('Unexpected table shape; review headers before export')
                if any('rowspan' in c.attrs or 'colspan' in c.attrs for c in cells):
                    raise ValueError('Merged data cells need explicit review')
                blocks.append({'kind': 'row', 'text': '\n'.join(f'{h}: {c.text()}' for h, c in zip(headers, cells))})
            return
        if active and node.tag in {'h2', 'h3', 'h4', 'h5', 'h6'}:
            blocks.append({'kind': 'heading', 'text': node.text()})
            return
        if active and node.tag in {'p', 'li'}:
            # Keep nested lists with their enclosing item; never emit them twice.
            value = node.text()
            links = [urljoin(BASE, a.attrs['href']) for a in node.descendants('a')
                     if a.attrs.get('href') and not a.attrs['href'].startswith(('#', 'javascript:'))]
            if links:
                value += '\nLinks: ' + '; '.join(dict.fromkeys(links))
            if value:
                blocks.append({'kind': 'text', 'text': value})
            return
        for child in node.children:
            if isinstance(child, Node):
                visit(child, active)

    visit(parser.root)
    if not blocks or not any(b['kind'] != 'heading' for b in blocks):
        raise ValueError('No source body content found')
    return blocks


def snapshot(slug, raw, resolved_url=None):
    title, url = SOURCES[slug]
    return {'title': title, 'source_url': url, 'resolved_url': resolved_url or url,
            'fetched_at': datetime.now(timezone.utc).isoformat(timespec='seconds'),
            'response_sha256': hashlib.sha256(raw).hexdigest(), 'blocks': parse_page(raw.decode('utf-8'))}


def passages(slug, source):
    title, url = SOURCES[slug]
    is_exam = slug in {'ap-exam-equivalency', 'ib-transfer-credit-equivalency'}
    policy = '\n'.join(b['text'] for b in source['blocks'] if b['kind'] == 'text') if is_exam else ''
    section, buffer, chunks, seen = 'Overview', [], [], set()

    def flush():
        if buffer:
            chunks.append((section, '\n'.join(buffer)))
            buffer.clear()

    for block in source['blocks']:
        value = block['text']
        if block['kind'] == 'heading':
            flush()
            section = value
        elif block['kind'] == 'row':
            flush()
            # Every equivalency stands alone with its source's score/credit policy.
            chunks.append((section, (policy + '\n\n' if is_exam else '') + value))
        else:
            # Split unusually long paragraphs, but keep each table row intact.
            words = value.split()
            pieces = [value] if len(words) <= 250 else [' '.join(words[i:i+250]) for i in range(0, len(words), 250)]
            for piece in pieces:
                key = (section, ' '.join(piece.split()))
                if key in seen:
                    continue
                seen.add(key)
                if sum(len(x.split()) for x in buffer) + len(piece.split()) > 250:
                    flush()
                buffer.append(piece)
    flush()
    records, fingerprints = [], set()
    for section, body in chunks:
        normalized = ' '.join(body.split())
        if normalized in fingerprints:
            continue
        fingerprints.add(normalized)
        digest = hashlib.sha256((section + '\n' + body).encode()).hexdigest()[:16]
        metadata = dict(document_type='exam_equivalency' if is_exam else 'academic_advising',
                        source_id=slug, source_reference=f'knowledge/sources/advising/{slug}.json',
                        source_url=url, title=title, section=section, section_order=len(records)+1,
                        fetched_at=source['fetched_at'], source_sha256=source['response_sha256'],
                        applicability_basis='Public guidance; current applicability must be confirmed with the source.',
                        time_sensitive=True)
        context = ''
        if slug == 'first-year-advising-registration-guide':
            match = re.search(r'Class of (\d{4})', ' '.join(b['text'] for b in source['blocks']))
            if not match:
                raise ValueError('First-year guide lacks an explicit class year')
            metadata['graduating_class'] = int(match[1])
            metadata['applicability_basis'] = 'Explicit source heading: Class of ' + match[1]
            context = 'Source audience: Class of ' + match[1] + '\n'
        if is_exam:
            context = 'Source uses Modes of Inquiry/Second Language terminology; entry-cohort applicability needs review.\n'
            metadata['curriculum_terminology'] = 'Modes of Inquiry / Second Language'
        text = title + '\n' + context + 'Section: ' + section + '\n\n' + body
        records.append(record(f'advising:{slug}:{digest}', text, **metadata))
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--from-cache', action='store_true', help='Extract previously downloaded HTML without network access')
    args = parser.parse_args()
    records, coverage = [], []
    for slug, (title, url) in SOURCES.items():
        path = OUTPUT / f'sources/advising/{slug}.json'
        if args.fetch or args.from_cache:
            cache = OUTPUT / f'cache/advising/{slug}.html'
            resolved = url
            if args.fetch:
                with urlopen(url, timeout=30) as response:
                    raw, resolved = response.read(), response.url
                cache.parent.mkdir(parents=True, exist_ok=True)
                cache.write_bytes(raw)
            else:
                raw = cache.read_bytes()
            source = snapshot(slug, raw, resolved)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(source, ensure_ascii=False, indent=2) + '\n')
        source = json.loads(path.read_text())
        prepared = passages(slug, source)
        records.extend(prepared)
        coverage.append({'source_url': url, 'records': len(prepared),
                         'table_rows': sum(b['kind'] == 'row' for b in source['blocks'])})
    validate(records)
    normalized = [' '.join(r['text'].split()) for r in records]
    if len(set(normalized)) != len(normalized):
        raise ValueError('Duplicate passage content')
    PASSAGES.parent.mkdir(parents=True, exist_ok=True)
    PASSAGES.write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in records))
    report = {'sources': coverage, 'total_passages': len(records), 'duplicate_records': 0,
              'degree_requirements': 'Reused canonical prepare_degree_requirements_knowledge.py; not duplicated here.',
              'review_notes': ['AP Music Theory has two distinct equivalencies; preserve both without assuming two credits.',
                               'First-year dates are Class of 2030 guidance; source contains July 14/15 wording differences.',
                               'AP/IB curriculum mappings use source terminology; do not infer newer curriculum applicability.']}
    out = OUTPUT / 'reports/advising-preprocessing.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
