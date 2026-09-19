"""Scrape the full course catalog, including courses not offered in any scraped term, into data/catalog/.

    python -m scraper.catalog                  # every subject, ~2,100 courses
    python -m scraper.catalog --subject CS     # one subject -> data/samples/catalog-CS/

Uses the same course records as scraper.scrape (normalize_course), minus the
term-specific section links. Course details are cached by course_id and shared
with term scrapes.
"""

import argparse
import json
import sys
from datetime import datetime, timezone

from . import config
from .client import AuthExpired, PeopleSoftClient
from .normalize import Catalog, CourseCodeExtractor, course_code, normalize_course
from .scrape import log, write


def scrape_catalog(career: str, subjects: list[str], delay: float, refresh: bool) -> None:
    client = PeopleSoftClient(delay=delay, use_cache=not refresh)
    subject_names = {s["subject"]: s["descr"] for s in client.catalog_subjects(career)}
    listing = {subj: client.catalog_subject_courses(subj, career) for subj in subject_names}
    catalog = Catalog({subj: [c["catalog_nbr"].strip() for c in entries] for subj, entries in listing.items()})
    extractor = CourseCodeExtractor(subject_names)

    wanted = [s.upper() for s in subjects] or sorted(listing)
    total = sum(len(listing[s]) for s in wanted)
    log(f"{total} catalog entries in {len(wanted)} subjects")
    # Keyed by (course_id, code). A cross-listed course is listed under each of its subjects
    # (SOC 245 and ANTH 245 are one course_id), and each listing gets its own record.
    courses: dict[tuple[str, str], dict] = {}
    done = 0
    for subj in wanted:
        for entry in listing[subj]:
            done += 1
            number = entry["catalog_nbr"].strip()
            key = (entry["crse_id"], course_code(subj, number))
            if key in courses:
                continue
            details = client.course_details(entry["crse_id"])
            rec = normalize_course(entry["crse_id"], details, subj, number, extractor, catalog)
            # The listing's has_open_terms flag is left out on purpose: checked against Fall 2026 and
            # Spring 2027, it's True for 449 courses offered in neither and False for 63 that are offered.
            rec["listing_effective_date"] = entry.get("effdt")
            courses[key] = rec
        log(f"[{done}/{total}] {subj}: {len(listing[subj])} courses  ({client.requests_made} requests so far)")

    out_dir = config.DATA_DIR / "catalog" if not subjects else config.DATA_DIR / "samples" / ("catalog-" + "-".join(wanted))
    out_dir.mkdir(parents=True, exist_ok=True)
    write(out_dir / "subjects.json", [{"code": k, "name": v} for k, v in sorted(subject_names.items())])
    write(out_dir / "courses.json", sorted(courses.values(), key=lambda c: (c["subject"], c["catalog_number"], c["course_id"])))
    write(out_dir / "meta.json", {
        "career": career,
        "subjects_filter": wanted if subjects else None,
        "scraped_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "counts": {"subjects": len(wanted), "listing_entries": total, "courses": len(courses)},
        "network_requests": client.requests_made,
    })
    log(f"Wrote {len(courses)} catalog courses to {out_dir.relative_to(config.ROOT)}/")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--career", default=config.DEFAULT_CAREER)
    ap.add_argument("--subject", action="append", default=[], help="subject code; repeatable (default: all)")
    ap.add_argument("--delay", type=float, default=0.75)
    ap.add_argument("--refresh", action="store_true", help="ignore the raw response cache")
    args = ap.parse_args()
    try:
        scrape_catalog(args.career, args.subject, args.delay, args.refresh)
    except AuthExpired as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
