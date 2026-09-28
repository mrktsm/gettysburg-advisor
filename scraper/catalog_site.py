"""Add the public catalog's requirement prose to the program templates.

The What-If templates (scraper/programs.py) are authoritative about *structure* — which
requirement lines exist, and their ids — but PeopleSoft never says which courses satisfy
a line. The department pages on gettysburg.edu do:

    What-If:  "Economics Core Courses"
    Catalog:  "Economics 103 and 104 / Economics 241, 243, 245 and 249 / Economics 350"

So this fills the gap the way the course scraper already handles prerequisites: keep both
texts side by side and let the reader compare them.

    python -m scraper.catalog_site            # enrich every matched program
    python -m scraper.catalog_site --report   # just show what matches what

Public pages, no login. Requests are cached under data/raw/catalog_site/ and spaced out.
"""

import argparse
import difflib
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

from . import config
from .normalize import Catalog, CourseCodeExtractor
from .scrape import log, write

SITE = "https://www.gettysburg.edu"
SITEMAP = f"{SITE}/sitemap.xml"
CACHE = config.RAW_CACHE_DIR / "catalog_site"
DELAY_S = 1.0
# Pages whose path says "here are the requirements".
REQUIREMENT_PAGE = re.compile(r"(major|minor|requirement)", re.I)
# Plan names carry a degree suffix the site doesn't use.
PLAN_SUFFIX = re.compile(r"\s*-\s*(BA|BS|BSME|BME|BM|M)\b|\bmajor\b|\bminor\b|-M$", re.I)
# Hand mappings where the department's web name differs from the plan name.
SLUG_ALIASES = {
    "WGS": "women-gender-sexuality", "IGS": "international-global-studies",
    "CIMS": "cinema-media-studies", "ES": "environmental-studies", "HS": "health-sciences",
    "ARTH": "art-and-art-history", "ARTS": "art-and-art-history", "CLA": "classics",
    "GS": "globalization-studies", "PP": "public-policy", "THA": "theatre-arts",
    "REL": "religious-studies", "GER": "german-studies", "ITAL": "italian-studies",
    "AS": "east-asian-studies", "LAS": "latin-american-caribbean-latino-studies",
    "MGT": "management", "POL": "political-science", "PSYCH": "psychology",
    "IDS": "interdisciplinary-studies",
}
# Paths to try when the sitemap has no requirements page for a program.
CANDIDATE_PATHS = ("programs/major-minor", "programs/major", "programs/requirements", "programs/minor")


def fetch(url: str, refresh: bool = False) -> str:
    """GET with an on-disk cache, so re-runs don't hit the site."""
    key = re.sub(r"[^a-z0-9]+", "_", url.lower().replace(SITE, "")).strip("_") or "index"
    path = CACHE / f"{key}.html"
    if path.exists() and not refresh:
        return path.read_text(encoding="utf-8")

    time.sleep(DELAY_S)
    response = requests.get(url, timeout=45, headers={"User-Agent": config.USER_AGENT})
    response.raise_for_status()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(response.text, encoding="utf-8")
    return response.text


def all_program_slugs(refresh: bool = False) -> list[str]:
    """Every program slug in the sitemap, whether or not it lists a requirements page."""
    xml = fetch(SITEMAP, refresh)
    slugs = set()
    for url in re.findall(r"<loc>(https://www\.gettysburg\.edu/academic-programs/[^<]*)</loc>", xml):
        tail = url.split("/academic-programs/", 1)[1].strip("/")
        if tail:
            slugs.add(tail.split("/")[0])
    return sorted(slugs)


def try_page(slug: str, refresh: bool) -> tuple[str, str] | None:
    """First candidate path for this slug that actually reads like requirements."""
    for path in CANDIDATE_PATHS:
        url = f"{SITE}/academic-programs/{slug}/{path}"
        try:
            section = requirements_section(page_text(fetch(url, refresh)))
        except requests.HTTPError:
            continue
        if len(section) > 200 and re.search(r"\b\d{3}\b", section):
            return url, section
    return None


def requirement_pages(refresh: bool = False) -> dict[str, list[str]]:
    """Program slug -> requirement page paths, from the sitemap."""
    xml = fetch(SITEMAP, refresh)
    pages: dict[str, list[str]] = {}
    for url in re.findall(r"<loc>(https://www\.gettysburg\.edu/academic-programs/[^<]*)</loc>", xml):
        tail = url.split("/academic-programs/", 1)[1].strip("/")
        if not tail or "/" not in tail:
            continue
        slug, _, page = tail.partition("/")
        if REQUIREMENT_PAGE.search(page) and not page.endswith(".dot"):
            pages.setdefault(slug, []).append(page)
    # Prefer the combined major/minor page when a program has several.
    for slug, paths in pages.items():
        paths.sort(key=lambda p: (p != "programs/major-minor", p != "programs/major", len(p)))
    return pages


def match_slug(code: str, name: str, slugs: list[str]) -> str | None:
    """Best guess at the department page for a plan."""
    if code in SLUG_ALIASES:
        return SLUG_ALIASES[code] if SLUG_ALIASES[code] in slugs else None
    plain = PLAN_SUFFIX.sub("", name).strip().lower()
    candidate = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")
    if candidate in slugs:
        return candidate
    close = difflib.get_close_matches(candidate, slugs, n=1, cutoff=0.82)
    return close[0] if close else None


def page_text(html: str) -> str:
    """Readable text of the page body."""
    body = re.sub(r"<(script|style|nav|header|footer)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
    body = re.sub(r"<(br|/p|/li|/h[1-6]|/div|/tr)[^>]*>", "\n", body)
    body = re.sub(r"<[^>]+>", " ", body)
    body = (body.replace("&nbsp;", " ").replace("&ndash;", "-").replace("&amp;", "&")
                .replace("&rsquo;", "'").replace("&#39;", "'"))
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in body.split("\n")]
    return "\n".join(line for line in lines if line)


def requirements_section(text: str) -> str:
    """The part of the page from the first requirements heading to the page furniture."""
    start = next((m.start() for m in re.finditer(r"(?im)^[^\n]{0,80}requirement", text)), 0)
    section = text[start:]
    for marker in ("Do great work", "#DoGreatWork", "Related links", "Contact us"):
        cut = section.find(marker)
        if cut > 0:
            section = section[:cut]
    return section.strip()


def enrich(refresh: bool, report_only: bool) -> None:
    pages = requirement_pages(refresh)
    slugs = all_program_slugs(refresh)
    log(f"{len(slugs)} program slugs; {len(pages)} list a requirements page in the sitemap")

    catalog_dir = config.DATA_DIR / "catalog"
    subjects = {s["code"]: s["name"] for s in json.loads((catalog_dir / "subjects.json").read_text())}
    numbers: dict[str, list[str]] = {}
    for course in json.loads((catalog_dir / "courses.json").read_text()):
        numbers.setdefault(course["subject"], []).append(course["catalog_number"])
    catalog, extractor = Catalog(numbers), CourseCodeExtractor(subjects)

    matched = unmatched = 0
    for path in sorted((config.DATA_DIR / "programs").glob("*.json")):
        if path.name == "programs.json":
            continue
        template = json.loads(path.read_text())
        slug = match_slug(template["code"], template["name"], slugs)
        if not slug:
            unmatched += 1
            log(f"  ? no page found for {template['code']:10} {template['name']}")
            continue

        found = try_page(slug, refresh)
        if not found:
            unmatched += 1
            log(f"  ? {slug} has no usable requirements page for {template['code']}")
            continue
        url, section = found
        matched += 1
        if report_only:
            log(f"  {template['code']:10} -> {url}")
            continue

        codes = [catalog.resolve(c) or c for c in extractor.extract(section)]
        template["catalog"] = {
            "url": url,
            # The department's own wording. Names the courses PeopleSoft's structure omits.
            "text": section,
            "course_codes": sorted(set(codes)),
            "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        write(path, template)
        log(f"  {template['code']:10} {len(section):5} chars, {len(set(codes)):3} course codes  <- {slug}")

    log(f"matched {matched} programs, {unmatched} without a page")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--refresh", action="store_true", help="ignore the page cache")
    ap.add_argument("--report", action="store_true", help="show plan -> page matches and exit")
    args = ap.parse_args()
    try:
        enrich(args.refresh, args.report)
    except requests.RequestException as e:
        sys.exit(f"Fetch failed: {e}")


if __name__ == "__main__":
    main()
