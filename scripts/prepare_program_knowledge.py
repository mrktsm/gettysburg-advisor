"""Export section-aware program chunks and complete parents, with a window baseline.

Offline by default; --fetch refreshes public landing pages (which embed curriculum tabs).
No PeopleSoft data, embeddings, or database writes are involved.
"""
import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
import re
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

if __package__:
    from .knowledge_records import ROOT, OUTPUT, record, validate
    from .program_chunking import section_spans, section_windows, validate_settings, word_slice
else:
    from knowledge_records import ROOT, OUTPUT, record, validate
    from program_chunking import section_spans, section_windows, validate_settings, word_slice

INDEX_URL = "https://www.gettysburg.edu/academics/all-programs"
SNAPSHOTS = OUTPUT / "cache/all-programs"
SOURCES = OUTPUT / "sources/program-curricula"
INDEX_SOURCE = SOURCES / "index.json"
OUTPUT_FILE = OUTPUT / "passages/programs/programs.jsonl"
PARENTS_FILE = OUTPUT / "passages/programs/programs-parents.jsonl"
REPORT_FILE = OUTPUT / "passages/programs/reports/programs-extraction-report.json"
EXPERIMENTS = OUTPUT / "experiments"
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
BLOCK = {"p", "div", "li", "ul", "ol", "br", "tr", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6"}


class Node:
    def __init__(self, tag="", attrs=()):
        self.tag, self.attrs, self.children = tag, dict(attrs), []

    def has_class(self, name):
        return name in self.attrs.get("class", "").split()

    def find(self, predicate):
        return [n for n in self.walk() if predicate(n)]

    def walk(self):
        yield self
        for child in self.children:
            if isinstance(child, Node):
                yield from child.walk()

    def text(self):
        if self.tag in {"script", "style", "noscript"} or self.has_class("gbc-accordion__top"):
            return ""
        body = "".join(c.text() if isinstance(c, Node) else c for c in self.children)
        return "\n" + body + "\n" if self.tag in BLOCK else body


class DOM(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.root = Node()
        self.stack = [self.root]
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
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

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def clean(node):
    return "\n".join(" ".join(s.split()) for s in node.text().splitlines() if s.strip())


def slug(value):
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def snapshot_path(url):
    return SNAPSHOTS / (slug(urlparse(url).path) + ".json")


def source_path(url):
    return SOURCES / (slug(urlparse(url).path) + ".json")


def load_page(url, fetch=False):
    path = snapshot_path(url)
    if fetch:
        with urlopen(Request(url, headers={"User-Agent": "Gettysburg-course-advising-research/1.0"}), timeout=30) as response:
            raw, resolved = response.read(), response.url
        page = dict(url=resolved, requested_url=url,
                    fetched_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    response_sha256=hashlib.sha256(raw).hexdigest(), html=raw.decode("utf-8"))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(page, ensure_ascii=False) + "\n", encoding="utf-8")
    else:
        page = json.loads(path.read_text(encoding="utf-8"))
    if hashlib.sha256(page["html"].encode("utf-8")).hexdigest() != page["response_sha256"]:
        raise ValueError(f"Snapshot hash mismatch: {path}")
    return page


def discover_programs(html):
    root = DOM(html).root
    programs = {}
    for heading in root.find(lambda n: n.tag == "h3"):
        for link in heading.find(lambda n: n.tag == "a"):
            url = urljoin(INDEX_URL, link.attrs.get("href", "")).split("#")[0].rstrip("/")
            if url.startswith(INDEX_URL + "/") and len(urlparse(url).path.strip("/").split("/")) == 3:
                programs[url] = clean(link)
    if not programs:
        raise ValueError("No program links found in index")
    return [{"name": name, "program_url": url} for url, name in programs.items()]


def curriculum(root, tab_name="Curriculum"):
    buttons = root.find(lambda n: n.tag == "button" and clean(n).lower() == tab_name.lower())
    if len(buttons) != 1:
        raise ValueError("Expected exactly one Curriculum tab")
    target = buttons[0].attrs.get("aria-controls")
    panes = root.find(lambda n: bool(target) and n.attrs.get("id") == target)
    if len(panes) != 1:
        raise ValueError("Missing Curriculum tab panel")
    return panes[0]


def extract_document(html, tab_name="Curriculum"):
    """Keep curriculum prose and requirement headings; exclude course-description widgets."""
    pane = curriculum(DOM(html).root, tab_name)
    # WYSIWYG blocks carry narrative requirements; accordions carry degree/minor rules.
    # Course listings and advising widgets outside these blocks are not requirement text.
    blocks = pane.find(lambda n: n.has_class("gbc-wysiwyg-text-block") or n.has_class("gbc-accordion"))
    if not blocks:
        raise ValueError("Curriculum panel has no supported content blocks")
    parts, labels = [], []
    for block in blocks:
        if block.has_class("gbc-accordion"):
            for item in block.find(lambda n: n.has_class("gbc-accordion__item")):
                toggles = item.find(lambda n: n.has_class("gbc-accordion__toggle"))
                bodies = item.find(lambda n: n.has_class("gbc-accordion__content"))
                if len(toggles) != 1 or len(bodies) != 1:
                    raise ValueError("Ambiguous requirement accordion")
                label, body = clean(toggles[0]), clean(bodies[0])
                if not body:
                    raise ValueError(f"Empty requirement: {label}")
                start = len(" ".join(parts).split())
                parts.append(label + "\n" + body)
                labels.append((start, len(" ".join(parts).split()), label))
        else:
            body = clean(block)
            if body:
                start = len(" ".join(parts).split())
                parts.append(body)
                labels.append((start, len(" ".join(parts).split()), "Curriculum context"))
    text = "\n\n".join(parts)
    if not text.strip():
        raise ValueError("Empty curriculum document")
    return text, labels


def related_pages(html, url, tab_name):
    """Follow only explicit local program-detail links in the selected curriculum tab."""
    pane = curriculum(DOM(html).root, tab_name)
    links = {}
    for node in pane.find(lambda n: n.tag == "a"):
        target = urljoin(url, node.attrs.get("href", "")).split("#")[0].rstrip("/")
        if (target.startswith(INDEX_URL + "/") and len(urlparse(target).path.strip("/").split("/")) > 3
                and not target.endswith("/curriculum")):
            links[target] = clean(node)
    return [{"name": name, "program_url": target} for target, name in links.items()]


def extract_detail(html):
    root = DOM(html).root
    mains = root.find(lambda n: n.tag == "main")
    if len(mains) != 1:
        raise ValueError("Expected one detail-page main region")
    bodies = mains[0].find(lambda n: n.has_class("field--name-body"))
    titles = mains[0].find(lambda n: n.tag == "h1")
    if not bodies or len(titles) != 1:
        raise ValueError("Unsupported program detail layout")
    title = clean(titles[0])
    text = "\n\n".join(clean(n) for n in bodies)
    if not text:
        raise ValueError("Empty program detail")
    return title, text, [(0, len(text.split()), title + " — linked program detail")]


def sliding_windows(text, window_words=250, overlap_words=40):
    validate_settings(window_words, overlap_words)
    words = text.split()
    result = []
    for start in range(0, len(words), window_words - overlap_words):
        end = min(start + window_words, len(words))
        result.append((start, end, " ".join(words[start:end])))
        if end == len(words):
            break
    return result


def prepare(fetch=False, window_words=250, overlap_words=40, strategy="section"):
    validate_settings(window_words, overlap_words)
    if strategy not in {"section", "window"}:
        raise ValueError("strategy must be section or window")
    if fetch or not INDEX_SOURCE.exists():
        index = load_page(INDEX_URL, fetch)
        programs = discover_programs(index["html"])
        SOURCES.mkdir(parents=True, exist_ok=True)
        INDEX_SOURCE.write_text(json.dumps(dict(source_url=INDEX_URL, fetched_at=index['fetched_at'],
                                               response_sha256=index['response_sha256'], programs=programs),
                                          ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    else:
        programs = json.loads(INDEX_SOURCE.read_text(encoding="utf-8"))["programs"]
    documents, coverage = {}, []
    for program in programs:
        row = dict(program)
        try:
            # This professional pathway publishes guidance, rather than a degree curriculum.
            guidance = program["name"] == "Health Professions Advising"
            tab_name = "Professional Pathways" if guidance else "Curriculum"
            path = source_path(program["program_url"])
            if not fetch and path.exists() and "related_program_pages" in json.loads(path.read_text(encoding="utf-8")):
                page = json.loads(path.read_text(encoding="utf-8"))
                text, labels = page["text"], page["labels"]
                if hashlib.sha256(text.encode()).hexdigest() != page["text_sha256"]:
                    raise ValueError(f"Extracted source hash mismatch: {path}")
            else:
                page = load_page(program["program_url"], fetch)
                root = DOM(page["html"]).root
                title_nodes = root.find(lambda n: n.tag == "h1")
                title = clean(title_nodes[0]) if title_nodes else program["name"]
                if program["name"] == "Pre-law Advising" and not clean(curriculum(root)):
                    text, labels = "", []
                else:
                    text, labels = extract_document(page["html"], tab_name)
                related = related_pages(page["html"], page["url"], tab_name)
                # Commit readable source documents, keeping the large raw HTML cache separate.
                page = {k: page[k] for k in ("url", "fetched_at", "response_sha256")}
                page.update(requested_url=program["program_url"], title=title, text=text, labels=labels,
                            text_sha256=hashlib.sha256(text.encode()).hexdigest(),
                            related_program_pages=related,
                            extraction_version="curriculum-window-v1")
                path.write_text(json.dumps(page, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            if not text and program["name"] == "Pre-law Advising":
                row.update(status="no_published_requirements", resolved_url=page["url"],
                           reason="The official Curriculum tab is empty; no requirements inferred.")
                coverage.append(row)
                continue
            resolved = page["url"].rstrip("/")
            row.update(status="guidance_only" if guidance else "processed", resolved_url=resolved,
                       redirected=resolved != program["program_url"],
                       requirement_headings=[label for _, _, label in labels], words=len(text.split()))
            if resolved not in documents:
                documents[resolved] = dict(page=page, text=text, labels=labels, programs=[], guidance=guidance)
            documents[resolved]["programs"].append(program)
        except (OSError, ValueError, KeyError) as exc:
            row.update(status="error", error=str(exc))
        coverage.append(row)

    supplemental = []
    links = {p["program_url"]: p for doc in documents.values() for p in doc["page"]["related_program_pages"]}
    for url, program in sorted(links.items()):
        row = dict(program)
        try:
            path = source_path(url)
            if not fetch and path.exists():
                page = json.loads(path.read_text(encoding="utf-8"))
                if hashlib.sha256(page["text"].encode()).hexdigest() != page["text_sha256"]:
                    raise ValueError(f"Extracted source hash mismatch: {path}")
            else:
                raw_page = load_page(url, fetch)
                title, text, labels = extract_detail(raw_page["html"])
                page = {k: raw_page[k] for k in ("url", "fetched_at", "response_sha256")}
                page.update(title=title, text=text, labels=labels, requested_url=url,
                            text_sha256=hashlib.sha256(text.encode()).hexdigest(),
                            extraction_version="program-detail-v1")
                path.write_text(json.dumps(page, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            documents[page["url"]] = dict(page=page, text=page["text"], labels=page["labels"],
                                           programs=[program], guidance=False, detail=True)
            row.update(status="processed", words=len(page["text"].split()), resolved_url=page["url"])
        except (OSError, ValueError, KeyError) as exc:
            row.update(status="error", error=str(exc))
        supplemental.append(row)

    review_findings = []
    summary_url = INDEX_URL + "/interdisciplinary-studies"
    detail_url = summary_url + "/middle-east-islamic-studies"
    if (summary_url in documents and detail_url in documents
            and "No more than four language courses" in documents[summary_url]["text"]
            and "no more than three language courses" in documents[detail_url]["text"]):
        review_findings.append(dict(program="Middle East and Islamic Studies",
                                    source_urls=[summary_url, detail_url],
                                    issue="The shared curriculum allows four language courses; the detail page allows three. "
                                          "The pages also describe elective counts differently. Confirm with the department before advising."))
    records, parents = [], []
    config_id = f"{strategy}-w{window_words}-o{overlap_words}"
    for url, doc in sorted(documents.items()):
        page = doc["page"]
        title = page["title"]
        reference = source_path(doc["programs"][0]["program_url"]).relative_to(ROOT).as_posix()
        labels = section_spans(doc["text"], doc["labels"])
        spans = labels if strategy == "section" else [(0, len(doc["text"].split()), "Complete curriculum document")]
        base_id = f"program:web:{slug(urlparse(url).path)}"
        context_ids = [f"{base_id}:section:{i}" for i, (_, _, label) in enumerate(labels, 1)
                       if label == "Curriculum context"] if strategy == "section" else []
        for section_index, (parent_start, parent_end, label) in enumerate(spans, 1):
            parent_id = f"{base_id}:{'section' if strategy == 'section' else 'document'}:{section_index}"
            parent_text = word_slice(doc["text"], parent_start, parent_end)
            common = dict(document_type=("program_guidance" if doc["guidance"] else
                                         "program_detail" if doc.get("detail") else "program_requirement"),
                          source_id="gettysburg-all-programs-web", source_reference=reference,
                          source_url=url, title=title, section=label, section_order=section_index,
                          program_id=slug(title), listed_programs="; ".join(p["name"] for p in doc["programs"]),
                          fetched_at=page["fetched_at"], source_sha256=page["response_sha256"],
                          source_text_sha256=page["text_sha256"], entry_cohort_scope="unspecified",
                          section_kind="context" if label == "Curriculum context" else "source_section",
                          related_context_policy="Same-source candidates only; applicability must be checked before use.",
                          related_context_ids=json.dumps([identifier for identifier in context_ids if identifier != parent_id]),
                          applicability_basis="Public source; entry-year and shared-rule applicability have not been established.")
            if review_findings and ("Middle East and Islamic Studies" in label or
                                    strategy == "window" and url == summary_url):
                common["source_conflict_note"] = review_findings[0]["issue"]
            parent = record(parent_id, parent_text, **common, record_type="parent",
                            word_start=parent_start, word_end=parent_end)
            parents.append(parent)
            windows = (section_windows(parent_text, window_words, overlap_words) if strategy == "section"
                       else sliding_windows(parent_text, window_words, overlap_words))
            chunk_ids = [f"{parent_id}:{config_id}:{i}" for i in range(1, len(windows) + 1)]
            for index, (start, end, body) in enumerate(windows, 1):
                absolute_start, absolute_end = parent_start + start, parent_start + end
                headings = [heading for a, b, heading in labels if a < absolute_end and b > absolute_start]
                context = f"Program: {title}\nSections: {'; '.join(headings)}"
                item = record(chunk_ids[index - 1], context + "\n\n" + body, **common,
                              record_type="chunk", parent_id=parent_id,
                              chunk_index=index, chunk_count=len(windows),
                              previous_chunk_id=chunk_ids[index - 2] if index > 1 else "",
                              next_chunk_id=chunk_ids[index] if index < len(windows) else "",
                              word_start=absolute_start, word_end=absolute_end,
                              parent_word_start=parent_start, parent_word_end=parent_end,
                              chunk_window_words=window_words, chunk_overlap_words=overlap_words,
                              chunk_strategy=strategy, chunk_config_id=config_id,
                              chunking_version="program-chunking-v2")
                # Preserve all intersecting headings on the whole-document baseline too.
                item["metadata"]["section"] = "; ".join(headings)
                records.append(item)
    validate(records)
    validate(parents)
    report = dict(index_url=INDEX_URL, programs_listed=len(programs),
                  programs_processed=sum(r["status"] == "processed" for r in coverage),
                  programs_with_guidance_only=sum(r["status"] == "guidance_only" for r in coverage),
                  programs_without_published_requirements=sum(r["status"] == "no_published_requirements" for r in coverage),
                  programs_failed=sum(r["status"] == "error" for r in coverage),
                  supplemental_pages=supplemental,
                  supplemental_pages_failed=sum(r["status"] == "error" for r in supplemental),
                  review_findings=review_findings,
                  unique_curriculum_documents=len(documents), total_chunks=len(records),
                  total_parent_sections=len(parents),
                  source_words=sum(len(d["text"].split()) for d in documents.values()),
                  chunk_body_words=sum(r["metadata"]["word_end"] - r["metadata"]["word_start"] for r in records),
                  chunking=dict(strategy=strategy, config_id=config_id, unit="words",
                                window_words=window_words, overlap_words=overlap_words,
                                boundary_policy="prefer line endings within parent" if strategy == "section" else "fixed word windows",
                                note="Context prefix is additional; not an embedding-token limit."),
                  coverage=coverage)
    return records, report, parents


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--window-words", type=int, default=250)
    parser.add_argument("--overlap-words", type=int, default=40)
    parser.add_argument("--strategy", choices=("section", "window"), default="section")
    parser.add_argument("--experiment", help="save this run under knowledge/experiments/NAME without replacing the default export")
    args = parser.parse_args(argv)
    if args.experiment and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", args.experiment):
        parser.error("experiment name must contain only letters, digits, underscores, or hyphens")
    try:
        records, report, parents = prepare(args.fetch, args.window_words, args.overlap_words, args.strategy)
    except ValueError as exc:
        parser.error(str(exc))
    if args.experiment:
        destination = EXPERIMENTS / args.experiment
        destination.mkdir(parents=True, exist_ok=True)
        outputs = dict(
            chunks=destination / OUTPUT_FILE.name,
            parents=destination / PARENTS_FILE.name,
            report=destination / REPORT_FILE.name,
        )
    else:
        OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
        REPORT_FILE.parent.mkdir(parents=True, exist_ok=True)
        outputs = dict(chunks=OUTPUT_FILE, parents=PARENTS_FILE, report=REPORT_FILE)
        destination = OUTPUT_FILE.parent
    report["outputs"] = {key: path.relative_to(ROOT).as_posix() for key, path in outputs.items()}
    outputs["report"].write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if report["programs_failed"] or report["supplemental_pages_failed"]:
        raise SystemExit("Incomplete coverage: report saved; existing chunk and parent exports were not replaced.")
    for key, items in (("chunks", records), ("parents", parents)):
        outputs[key].write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in items), encoding="utf-8")
    print(f"Prepared {len(records)} chunks from {report['unique_curriculum_documents']} documents; "
          f"{report['programs_processed']} requirement listings, {report['programs_with_guidance_only']} guidance only, "
          f"{report['programs_without_published_requirements']} without published requirements, "
          f"{report['programs_failed']} errors ({report['programs_listed']} total listings).")
    print(f"Strategy: {args.strategy}; {len(parents)} complete parents. Output: {destination.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
