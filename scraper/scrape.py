"""Scrape one term's courses and sections into data/terms/<term>/.

    python -m scraper.scrape --list-terms
    python -m scraper.scrape --term 2268 --subject CS          # one department
    python -m scraper.scrape --term 2268                       # whole term
    python -m scraper.scrape --term 2268 --no-class-details    # skip per-section extras (~2x faster)

Raw responses are cached under data/raw/, so re-runs only hit the network for new
items. Pass --refresh to re-download (e.g. to get current seat counts).
"""

import argparse
import json
import sys
from datetime import datetime, timezone

from . import config
from .client import AuthExpired, PeopleSoftClient
from .normalize import Catalog, CourseCodeExtractor, course_code, normalize_course, normalize_section


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def scrape(term: str | None, career: str, subjects: list[str], class_details: bool, delay: float,
           refresh: bool, limit: int | None) -> None:
    client = PeopleSoftClient(delay=delay, use_cache=not refresh)
    boot = client.bootstrap()
    term_names = {t["strm"]: t["descr"] for t in boot["terms"]}
    term = term or boot["default_term"]
    if term not in term_names:
        sys.exit(f"Unknown term {term}. Known: {', '.join(f'{k} ({v})' for k, v in term_names.items())}")
    log(f"Term {term} ({term_names[term]}), career {career}")

    subject_names = {s["subject"]: s["descr"] for s in client.subjects(term, career)}
    # Prerequisites can name subjects with nothing scheduled this term, so use the whole catalog.
    catalog_subject_names = {s["subject"]: s["descr"] for s in client.catalog_subjects(career)}
    extractor = CourseCodeExtractor(catalog_subject_names | subject_names)
    # Every course number in the catalog, to check the course codes prerequisites mention.
    catalog = Catalog({subj: [c["catalog_nbr"].strip() for c in client.catalog_subject_courses(subj, career)]
                       for subj in catalog_subject_names})

    if subjects:
        listed = [c for subj in subjects for c in client.browse_courses(term, career, subj.upper())]
    else:
        listed = client.browse_courses(term, career, "")
    listed = listed[:limit] if limit else listed
    log(f"{len(listed)} courses to fetch")

    # Keyed by (course_id, code): one code can be two courses, e.g. MATH 112 is both
    # "Calculus II" and "Calculus II (Honors)".
    courses: dict[tuple[str, str], dict] = {}
    sections: dict[int, dict] = {}
    for i, c in enumerate(listed, 1):
        code = course_code(c["subject"], c["catalog_nbr"])
        details = client.course_details(c["crse_id"])
        key = (c["crse_id"], code)
        courses[key] = normalize_course(c["crse_id"], details, c["subject"].strip(), c["catalog_nbr"].strip(),
                                        extractor, catalog)
        raw_sections = client.browse_sections(term, career, c["subject"], c["catalog_nbr"], c["crse_id"])
        for s in raw_sections:
            # Combined/cross-listed sections can show up under more than one course.
            if s["class_nbr"] in sections:
                continue
            extra = client.class_details(term, s["class_nbr"]) if class_details else None
            sections[s["class_nbr"]] = normalize_section(s, term, term_names[term], extra)
        courses[key]["section_class_numbers"] = [s["class_nbr"] for s in raw_sections]
        log(f"[{i}/{len(listed)}] {code}: {len(raw_sections)} sections  ({client.requests_made} requests so far)")

    # Partial runs go to data/samples/ so a test never overwrites a full-term dataset.
    if subjects or limit:
        tag = "-".join([term, *[s.upper() for s in subjects]] + ([f"first{limit}"] if limit else []))
        out_dir = config.DATA_DIR / "samples" / tag
    else:
        out_dir = config.DATA_DIR / "terms" / term
    out_dir.mkdir(parents=True, exist_ok=True)
    write(out_dir / "subjects.json", [{"code": k, "name": v} for k, v in sorted(subject_names.items())])
    write(out_dir / "courses.json", sorted(courses.values(), key=lambda c: (c["subject"], c["catalog_number"], c["course_id"])))
    write(out_dir / "sections.json", sorted(sections.values(), key=lambda s: (s["course_code"], s["section"])))
    write(out_dir / "meta.json", {
        "term": term,
        "term_name": term_names[term],
        "career": career,
        "subjects_filter": [s.upper() for s in subjects] or None,
        "limit": limit,
        "class_details": class_details,
        "scraped_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "counts": {"subjects": len(subject_names), "courses": len(courses), "sections": len(sections)},
        "network_requests": client.requests_made,
    })
    log(f"Wrote {len(courses)} courses and {len(sections)} sections to {out_dir.relative_to(config.ROOT)}/")


def write(path, data) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--term", help="term code, e.g. 2268 = Fall 2026 (default: PeopleSoft's current term)")
    ap.add_argument("--career", default=config.DEFAULT_CAREER, help="UGRD or GRAD (default: UGRD)")
    ap.add_argument("--subject", action="append", default=[], help="subject code; repeatable (default: all)")
    ap.add_argument("--limit", type=int, help="only fetch the first N courses (for testing)")
    ap.add_argument("--no-class-details", dest="class_details", action="store_false",
                    help="skip per-section class notes/consent/textbooks")
    ap.add_argument("--delay", type=float, default=0.75, help="seconds between requests (default: 0.75)")
    ap.add_argument("--refresh", action="store_true", help="ignore the raw response cache")
    ap.add_argument("--list-terms", action="store_true", help="print available terms and exit")
    args = ap.parse_args()

    try:
        if args.list_terms:
            boot = PeopleSoftClient(delay=args.delay).bootstrap()
            for t in boot["terms"]:
                print(f"{t['strm']}  {t['descr']}{'  (default)' if t.get('default') else ''}")
            return
        scrape(args.term, args.career, args.subject, args.class_details, args.delay, args.refresh, args.limit)
    except AuthExpired as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
