"""Match extracted course concepts to Wikipedia articles and save the article text.

Step 2 of the concept-knowledge pipeline (extract -> Wikipedia -> passages -> embed -> index).
Reads knowledge/sources/course-concepts/<SUBJECT>.json (from extract_course_concepts.py) and writes

  knowledge/sources/concepts/wikipedia-concepts.json   one record per concept (matched or not)
  knowledge/sources/concepts/wikipedia-concepts.md     concept -> page table, for human review

No LLM is involved. A concept is a (term, context) pair, so "graph" in data structures and
"graph" in math are separate records. Matching rules, in order:

  1. the article titled "<term> (<context>)", e.g. "Queue (abstract data type)"
  2. the article titled "<term>" (redirects followed, disambiguation pages skipped), accepted
     only if its opening text mentions the context, so "tree" does not match the plant
  3. a search result whose title equals the term, with the same context check

Anything else is status "unresolved": kept for review, never turned into a passage.

Lookups are batched (up to 20 titles per request) and cached per title under
knowledge/cache/wikipedia/, so a run makes a handful of requests and reruns are free and give
identical output. --refresh refetches. Article text is CC BY-SA; each record keeps the
URL and revision id for attribution.

  .venv/bin/python scripts/fetch_wikipedia_concepts.py --subject CS
  .venv/bin/python scripts/fetch_wikipedia_concepts.py --subject CS --limit 10
  .venv/bin/python scripts/fetch_wikipedia_concepts.py --all
"""
import argparse
import hashlib
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.extract_course_concepts import OUTPUT as CONCEPTS_DIR

OUTPUT = ROOT / "knowledge/sources/concepts"
CACHE = ROOT / "knowledge/cache/wikipedia"
API = "https://en.wikipedia.org/w/api.php"
# Wikipedia asks for a descriptive agent; deliberately generic (no personal contact details).
USER_AGENT = "CourseAdvisorConceptBuilder/1.0 (educational course-advising project)"
SEARCH_LIMIT = 5
MAX_WORDS = 400
REQUEST_DELAY = 1.0
BATCH_SIZE = 20  # the API returns lead extracts for at most 20 pages per request
LICENSE = "CC BY-SA 4.0"
STOP_WORDS = {"and", "the", "of", "for", "science", "theory"}
PAGE_PROPS = {"prop": "extracts|pageprops|info", "exintro": 1, "explaintext": 1,
              "exlimit": "max", "ppprop": "disambiguation", "inprop": "url"}


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def concept_id(term, context):
    return f"{slug(term)}--{slug(context)}" if context else slug(term)


def build_concepts(source_dir=CONCEPTS_DIR):
    """Group every course's concepts by (term, context); keep the courses that mention each."""
    concepts = {}
    for path in sorted(Path(source_dir).glob("*.json")):
        data = json.loads(path.read_text())
        for course in data["courses"]:
            for item in course["concepts"]:
                key = concept_id(item["term"], item["context"])
                entry = concepts.setdefault(key, {
                    "id": key, "term": item["term"], "context": item["context"], "courses": [],
                })
                ref = {"code": course["code"], "title": course["title"], "subject": data["subject"]}
                if ref not in entry["courses"]:
                    entry["courses"].append(ref)
    return concepts


def trim_extract(text, max_words=MAX_WORDS):
    """Whole-sentence cut at about max_words, so a passage never ends mid-sentence."""
    text = re.sub(r"\n{2,}", "\n", (text or "").strip())
    words = text.split()
    if len(words) <= max_words:
        return text
    cut = " ".join(words[:max_words])
    end = max(cut.rfind(". "), cut.rfind(".\n"))
    return cut[:end + 1] if end > len(cut) // 2 else cut


def normalize(text):
    """Comparable form of a title or term: no parenthetical, hyphens as spaces, singular."""
    text = re.sub(r"\(.*?\)", "", text.lower()).replace("-", " ")
    words = re.sub(r"[^a-z0-9 ]", "", text).split()
    return " ".join(w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in words)


def mentions_context(extract, context):
    """True when no context was given, or the lead text shares a meaningful word with it."""
    words = [w for w in re.findall(r"[a-z]+", context.lower()) if len(w) > 3 and w not in STOP_WORDS]
    if not words:
        return True
    lead = extract.lower()
    return any(w in lead or w.rstrip("s") in lead for w in words)


def page_record(page):
    return {
        "title": page["title"], "pageid": page["pageid"], "url": page.get("fullurl"),
        "revision": page.get("lastrevid"),
        "disambiguation": "disambiguation" in (page.get("pageprops") or {}),
        "extract": (page.get("extract") or "").strip(),
    }


def follow(title, data):
    """Where a requested title ended up: apply the API's normalization, then redirects."""
    for key in ("normalized", "redirects"):
        for _ in range(5):
            step = next((m["to"] for m in data.get("query", {}).get(key, []) if m["from"] == title), None)
            if step is None:
                break
            title = step
    return title


class Wikipedia:
    """Batched title lookup (redirects followed) and search, cached per title on disk."""

    def __init__(self, client, cache=CACHE, refresh=False, delay=REQUEST_DELAY):
        self.client, self.cache, self.refresh, self.delay = client, Path(cache), refresh, delay
        self.requests = 0

    def _get(self, params):
        for attempt in range(6):
            response = self.client.get(API, params=params, headers={"User-Agent": USER_AGENT})
            if response.status_code == 429:
                retry_after = response.headers.get("Retry-After", "")
                time.sleep(int(retry_after) if retry_after.isdigit() else 5 * 2 ** attempt)
                continue
            response.raise_for_status()
            self.requests += 1
            time.sleep(self.delay)
            return response.json()
        raise RuntimeError("Wikipedia rate limit; try again later")

    def _path(self, kind, key):
        return self.cache / kind / f"{hashlib.sha256(key.encode()).hexdigest()[:20]}.json"

    def _read(self, kind, key):
        path = self._path(kind, key)
        if path.exists() and not self.refresh:
            return True, json.loads(path.read_text())["result"]
        return False, None

    def _write(self, kind, key, result):
        path = self._path(kind, key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"key": key, "result": result}, indent=2) + "\n")

    def lookup_many(self, titles):
        """{title: page or None} for exact titles (redirects followed); one request per 20 uncached."""
        found, todo = {}, []
        for title in dict.fromkeys(titles):
            hit, page = self._read("title", title)
            if hit:
                found[title] = page
            else:
                todo.append(title)
        for i in range(0, len(todo), BATCH_SIZE):
            batch = todo[i:i + BATCH_SIZE]
            data = self._get({
                "action": "query", "format": "json", "formatversion": 2, "redirects": 1,
                "titles": "|".join(batch), **PAGE_PROPS})
            pages = {p["title"]: p for p in data.get("query", {}).get("pages", [])
                     if not p.get("missing") and "pageid" in p}
            for title in batch:
                page = pages.get(follow(title, data))
                found[title] = page_record(page) if page else None
                self._write("title", title, found[title])
        return found

    def search(self, query):
        hit, results = self._read("search", query)
        if hit:
            return results
        data = self._get({
            "action": "query", "format": "json", "formatversion": 2, "generator": "search",
            "gsrsearch": query, "gsrlimit": SEARCH_LIMIT, "gsrnamespace": 0, **PAGE_PROPS})
        pages = sorted(data.get("query", {}).get("pages", []), key=lambda p: p.get("index", 99))
        results = [page_record(p) for p in pages if not p.get("missing") and "pageid" in p]
        self._write("search", query, results)
        return results


def usable(page):
    return page and not page["disambiguation"] and page["extract"]


def match_concepts(concepts, wiki):
    """Apply the matching rules to every concept, batching the lookups.

    Returns {concept id: (page or None, titles considered)}.
    """
    matches = {c["id"]: None for c in concepts}
    considered = {c["id"]: [] for c in concepts}

    def note(concept, page):
        if page and page["title"] not in considered[concept["id"]]:
            considered[concept["id"]].append(page["title"])

    pending = [c for c in concepts if c["context"]]
    titles = wiki.lookup_many([f"{c['term']} ({c['context']})" for c in pending])
    for concept in pending:
        page = titles[f"{concept['term']} ({concept['context']})"]
        note(concept, page)
        if usable(page):
            matches[concept["id"]] = page

    pending = [c for c in concepts if matches[c["id"]] is None]
    titles = wiki.lookup_many([c["term"] for c in pending])
    for concept in pending:
        page = titles[concept["term"]]
        note(concept, page)
        if usable(page) and mentions_context(page["extract"], concept["context"]):
            matches[concept["id"]] = page

    for concept in [c for c in concepts if matches[c["id"]] is None]:
        for page in wiki.search(f"{concept['term']} {concept['context']}".strip()):
            note(concept, page)
            if usable(page) and normalize(page["title"]) == normalize(concept["term"]) \
                    and mentions_context(page["extract"], concept["context"]):
                matches[concept["id"]] = page
                break
    return {key: (matches[key], considered[key]) for key in matches}


def to_record(concept, page, considered):
    record = {k: concept[k] for k in ("id", "term", "context", "courses")}
    record["candidates"] = considered
    if page is None:
        record["status"] = "unresolved"
        return record
    record.update({
        "status": "matched", "wikipedia_title": page["title"], "wikipedia_pageid": page["pageid"],
        "wikipedia_url": page["url"], "wikipedia_revision": page["revision"],
        "license": LICENSE, "extract": trim_extract(page["extract"]),
    })
    return record


def write_review(path, records):
    matched = [r for r in records if r["status"] == "matched"]
    lines = ["# Wikipedia concept matches (review)", "",
             f"{len(matched)} matched, {len(records) - len(matched)} unresolved, {len(records)} total.", "",
             "## Matched", "", "| Concept | Field | Wikipedia article | Courses |", "|---|---|---|---|"]
    for r in matched:
        courses = ", ".join(c["code"] for c in r["courses"])
        lines.append(f"| {r['term']} | {r['context']} | [{r['wikipedia_title']}]({r['wikipedia_url']}) | {courses} |")
    lines += ["", "## Unresolved (no passage will be built)", "",
              "| Concept | Field | Pages considered | Courses |", "|---|---|---|---|"]
    for r in records:
        if r["status"] != "matched":
            courses = ", ".join(c["code"] for c in r["courses"])
            lines.append(f"| {r['term']} | {r['context']} | {'; '.join(r['candidates']) or '_none_'} | {courses} |")
    path.write_text("\n".join(lines) + "\n")


def run(subjects, *, limit=None, refresh=False, source=CONCEPTS_DIR, output=OUTPUT, cache=CACHE):
    import httpx

    universe = build_concepts(source)
    wanted = {s.upper() for s in subjects} if subjects else None
    selected = [c for c in universe.values()
                if wanted is None or any(ref["subject"].upper() in wanted for ref in c["courses"])]
    if not selected:
        sys.exit("No concepts found. Run scripts/extract_course_concepts.py for these subjects first.")
    selected.sort(key=lambda c: c["id"])
    if limit is not None:
        selected = selected[:limit]

    output.mkdir(parents=True, exist_ok=True)
    json_path = output / "wikipedia-concepts.json"
    existing = {}
    if json_path.exists():
        existing = {r["id"]: r for r in json.loads(json_path.read_text())["concepts"]}
    with httpx.Client(timeout=60) as client:
        wiki = Wikipedia(client, cache, refresh)
        try:
            matches = match_concepts(selected, wiki)
            for concept in selected:
                page, considered = matches[concept["id"]]
                existing[concept["id"]] = record = to_record(concept, page, considered)
                print(f"{concept['term']} ({concept['context']}): "
                      f"{record.get('wikipedia_title', 'UNRESOLVED')}")
        except (RuntimeError, httpx.HTTPError) as error:
            # Nothing is saved for this run, but the cache keeps every lookup done so far.
            print(f"Stopped early: {error}. Rerun to continue from the cache.")
        print(f"Wikipedia requests this run: {wiki.requests}")
    records = [existing[k] for k in sorted(existing)]
    json_path.write_text(json.dumps({"source": "wikipedia", "license": LICENSE, "concepts": records}, indent=2) + "\n")
    write_review(output / "wikipedia-concepts.md", records)
    matched = sum(r["status"] == "matched" for r in records)
    print(f"-> {json_path.relative_to(ROOT)} and .md ({matched} matched of {len(records)})")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--subject", nargs="+", help="Subject codes whose concepts to process, e.g. CS")
    group.add_argument("--all", action="store_true", help="Every extracted concept")
    parser.add_argument("--limit", type=int, help="Max concepts (trial runs)")
    parser.add_argument("--refresh", action="store_true", help="Ignore the cache and refetch")
    args = parser.parse_args(argv)
    run(None if args.all else args.subject, limit=args.limit, refresh=args.refresh)


if __name__ == "__main__":
    main()
