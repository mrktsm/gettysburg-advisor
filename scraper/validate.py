"""Check a scraped term for completeness and accuracy.

    python -m scraper.validate --term 2268
    python -m scraper.validate --dir data/samples/2268-CS     # a partial run
    python -m scraper.validate --catalog                      # the full course catalog

Cross-checks against sources other than the ones the scraper used:
  * Class Search (a separate PeopleSoft search) must list exactly the same sections,
    with the same times, rooms, instructors and components.
  * The Class Details page must agree with BrowseSections on seats and meeting times
    (this also checks our own time parsing).
  * Every course code mentioned in a prerequisite must exist in the full course catalog.
Plus internal sanity checks. Writes validation.json and validation.md next to the data.

Severity: "error" = the data is probably wrong or incomplete; "review" = a human should
read it (e.g. prerequisite prose the parser may have missed); "info" = worth knowing.
"""

import argparse
import json
import re
import sys
from collections import defaultdict
from datetime import datetime

from . import config
from .client import AuthExpired, PeopleSoftClient
from .normalize import Catalog, CourseCodeExtractor, classify_enforced, course_code, normalize_section

# Values that legitimately change between two requests a few minutes apart.
DYNAMIC_FIELDS = ("capacity", "enrolled", "seats_available", "waitlist_total", "waitlist_capacity", "status")
STATIC_FIELDS = ("course_code", "section", "component", "credits", "class_status", "enrollment_section",
                 "session_code", "start_date", "end_date")
REQUISITE_WORDS = re.compile(
    r"[^.]*\b(prereq\w*|pre-req\w*|co-?requisite\w*|permission of|consent of|open only to|open to|restricted to|"
    r"recommended|placement|standing|may not be taken|credit (?:will )?not be given|cannot receive credit|"
    r"not open to)\b[^.]*\.?", re.I)


class Report:
    def __init__(self):
        self.issues = []

    def add(self, severity: str, check: str, subject: str, message: str, **data):
        self.issues.append({"severity": severity, "check": check, "item": subject, "message": message, **data})

    def by(self, severity):
        return [i for i in self.issues if i["severity"] == severity]


def _meeting_key(m: dict) -> tuple:
    return (tuple(m["days"]), m["start_time"], m["end_time"], m["building_code"], m["room"], m["tba"])


def _ampm_to_24h(t: str | None) -> str | None:
    """Class Details shows '9:00AM'; convert to '09:00' to compare with our parse."""
    if not t:
        return None
    return datetime.strptime(t.strip(), "%I:%M%p").strftime("%H:%M")


def load_catalog(client: PeopleSoftClient, career: str) -> tuple[Catalog, dict[str, str]]:
    names = {s["subject"]: s["descr"] for s in client.catalog_subjects(career)}
    return Catalog({subj: [c["catalog_nbr"].strip() for c in client.catalog_subject_courses(subj, career)]
                    for subj in names}), names


def check_prerequisites(rep: Report, courses: list[dict], catalog: Catalog, extractor: CourseCodeExtractor) -> None:
    for c in courses:
        p = c["prerequisites"]
        enforced, etype = p["enforced_text"], p["enforced_type"]
        cat_pre = p["catalog_prerequisite_text"]
        for code in p["unresolved_course_codes"]:
            rep.add("review", "prereq_course_not_in_catalog", c["code"],
                    f"requirement text names {code}, which isn't in the current catalog (retired or renumbered?)",
                    enforced=enforced, catalog=cat_pre)
        for code in (p["prerequisite_course_codes"] + p["corequisite_course_codes"] + p["credit_exclusion_course_codes"]
                     + p["recommended_course_codes"]):
            if not catalog.has(code):  # resolution should make this impossible
                rep.add("error", "unresolved_code_leaked", c["code"], f"{code} is not in the catalog")
        # Bare numbers get the course's own subject ("101, 102" in a POL course); list them so a
        # person can confirm that reading.
        enforced_body = classify_enforced(enforced, c["code"], extractor)[1] or ""
        for label, text in (("enforced", enforced_body if etype in ("prerequisite", "corequisite") else None),
                            ("catalog", cat_pre)):
            _, unbound = extractor.scan(text)
            if unbound:
                rep.add("info", "number_assumed_own_subject", c["code"],
                        f"{label} text has {unbound} with no subject; read as {c['subject']} courses: {text!r}")
        if etype in ("restriction", "credit_exclusion"):
            rep.add("info", f"enforced_{etype}", c["code"], f"{enforced!r}")
        if etype == "prerequisite" and not p["prerequisite_course_codes"] and not p["unresolved_course_codes"]:
            rep.add("info", "prereq_without_courses", c["code"], f"enforced prerequisite names no course: {enforced!r}")
        if not cat_pre and not p["catalog_corequisite_text"] and not p["catalog_exclusion_text"]:
            hits = [m.group(0).strip() for m in REQUISITE_WORDS.finditer(c["description"] or "")]
            if hits:
                rep.add("review", "requirement_prose_in_description", c["code"],
                        "description states a requirement outside a 'Prerequisite:' sentence (kept in description)",
                        sentences=hits, enforced=enforced)
        def resolved(text):  # compare what the codes refer to, e.g. "Music 142" == "MUS_CLAS 142"
            return {catalog.resolve(x) or x for x in extractor.extract(text, c["subject"])} - {c["code"]}
        strip_rec = lambda t: re.sub(r"[^.;]*\brecommend\w*[^.;]*[.;]?", " ", t or "", flags=re.I)
        enf_codes = resolved(strip_rec(enforced_body)) if etype == "prerequisite" else set()
        cat_codes = resolved(strip_rec(cat_pre))
        if enf_codes and cat_codes and enf_codes != cat_codes:
            rep.add("review", "enforced_vs_catalog", c["code"], "enforced and catalog prerequisites name different courses",
                    enforced=enforced, catalog=cat_pre)
        if cat_codes and etype != "prerequisite":
            rep.add("info", "catalog_prereq_not_enforced", c["code"],
                    f"catalog lists a prerequisite PeopleSoft doesn't enforce: {cat_pre!r}")


def validate(term_dir, career: str, delay: float) -> Report:
    meta = json.loads((term_dir / "meta.json").read_text())
    term = meta["term"]
    courses = json.loads((term_dir / "courses.json").read_text())
    sections = {s["class_number"]: s for s in json.loads((term_dir / "sections.json").read_text())}
    subjects = json.loads((term_dir / "subjects.json").read_text())
    subject_names = {s["code"]: s["name"] for s in subjects}
    # Partial runs only cover some subjects, so only cross-check those.
    checked_subjects = meta.get("subjects_filter") or sorted(subject_names)
    client = PeopleSoftClient(delay=delay)
    rep = Report()
    print(f"Validating {len(courses)} courses / {len(sections)} sections for term {term}", file=sys.stderr)

    # 1. Class Search must list the same sections with the same static facts ------------
    term_name = next(iter(sections.values()))["term_name"] if sections else None
    other: dict[int, dict] = {}
    for i, subj in enumerate(checked_subjects, 1):
        for row in client.class_search(term, subj):
            if row.get("acad_career") not in (None, "", career):
                continue
            other[row["class_nbr"]] = normalize_section(row, term, term_name)
        print(f"  class search {i}/{len(checked_subjects)} {subj}", file=sys.stderr)
    if meta.get("limit"):
        other = {n: o for n, o in other.items() if n in sections}  # --limit runs skip courses on purpose
    for nbr in sorted(set(other) - set(sections)):
        o = other[nbr]
        rep.add("error", "missing_section", f'{o["course_code"]}-{o["section"]}',
                f"Class Search lists class #{nbr} but the scrape doesn't have it", class_number=nbr)
    for nbr in sorted(set(sections) - set(other)):
        s = sections[nbr]
        if s["course_code"].split(" ")[0] not in subject_names:
            # e.g. WW 104 "Off-Campus": listed by Browse Classes but not a searchable subject.
            rep.add("info", "unsearchable_section", f'{s["course_code"]}-{s["section"]}',
                    f"class #{nbr}'s subject isn't in the term's subject list, so Class Search can't list it")
            continue
        rep.add("error", "extra_section", f'{s["course_code"]}-{s["section"]}',
                f"Scraped class #{nbr} is not in Class Search", class_number=nbr)
    drift = 0
    for nbr in sorted(set(sections) & set(other)):
        s, o = sections[nbr], other[nbr]
        label = f'{s["course_code"]}-{s["section"]}'
        for f in STATIC_FIELDS:
            if s.get(f) != o.get(f):
                rep.add("error", "class_search_mismatch", label, f"{f}: scraped {s.get(f)!r} vs Class Search {o.get(f)!r}")
        if sorted(map(_meeting_key, s["meetings"])) != sorted(map(_meeting_key, o["meetings"])):
            rep.add("error", "class_search_mismatch", label, "meetings differ",
                    scraped=s["meetings"], class_search=o["meetings"])
        # Browse Classes gives the full topic title, Class Search a 30-char short form.
        if bool(s["topic"]) != bool(o["topic"]):
            rep.add("error", "class_search_mismatch", label, f'topic: scraped {s["topic"]!r} vs Class Search {o["topic"]!r}')
        elif s["topic"] != o["topic"]:
            rep.add("info", "topic_short_form", label, f'full {s["topic"]!r} / short {o["topic"]!r}')
        if sorted(s["instructors"]) != sorted(o["instructors"]):
            rep.add("error", "class_search_mismatch", label,
                    f'instructors: scraped {s["instructors"]} vs Class Search {o["instructors"]}')
        changed = [f for f in DYNAMIC_FIELDS if s.get(f) != o.get(f)]
        if changed:
            drift += 1
            rep.add("info", "enrollment_drift", label, "seat counts changed since scrape: " +
                    ", ".join(f"{f} {s.get(f)}→{o.get(f)}" for f in changed))

    # 2. Class Details page must agree with BrowseSections ------------------------------
    for nbr, s in sections.items():
        label = f'{s["course_code"]}-{s["section"]}'
        cd = client.class_details(term, nbr)  # cached from the scrape
        avail = cd.get("class_availability", {})
        if str(avail.get("class_capacity")) != str(s["capacity"]):
            rep.add("info", "details_seat_mismatch", label,
                    f'capacity {s["capacity"]} vs Class Details {avail.get("class_capacity")}')
        ours = sorted((m["start_time"], m["end_time"]) for m in s["meetings"] if not m["tba"])
        theirs = sorted((_ampm_to_24h(m.get("meeting_time_start")), _ampm_to_24h(m.get("meeting_time_end")))
                        for m in cd.get("meetings", []) if m.get("meeting_time_start") and m.get("days") != "TBA")
        if ours != theirs:
            rep.add("error", "details_time_mismatch", label, f"meeting times {ours} vs Class Details {theirs}")

    # 2b. A section can carry its own requirement that differs from its course's ----------
    norm = lambda t: " ".join((t or "").split()) or None
    course_req = {(c["course_id"], c["code"]): c["prerequisites"]["enforced_text"] for c in courses}
    for nbr, s in sections.items():
        if not s["enrollment_section"] or "details" not in s:
            continue  # labs etc. are enrolled through their lecture
        req = course_req.get((s["course_id"], s["course_code"]))
        if norm(s["details"]["enrollment_requirements"]) != norm(req):
            rep.add("review", "section_requirement_differs", f'{s["course_code"]}-{s["section"]}',
                    "section's requirement (shown on Class Details) differs from the course's",
                    section=s["details"]["enrollment_requirements"], course=req)

    # 3. Course-level completeness -------------------------------------------------------
    catalog, catalog_names = load_catalog(client, career)
    extractor = CourseCodeExtractor(catalog_names | subject_names)
    listed = client.browse_courses(term, career, "")
    if meta.get("subjects_filter"):
        listed = [c for c in listed if c["subject"] in meta["subjects_filter"]]
    have = {(c["course_id"], c["code"]) for c in courses}
    if not meta.get("limit"):
        for c in listed:
            if (c["crse_id"], course_code(c["subject"], c["catalog_nbr"])) not in have:
                rep.add("error", "missing_course", course_code(c["subject"], c["catalog_nbr"]),
                        f'Browse Classes lists course {c["crse_id"]} ({c["descr"]}) but the scrape has no record')
    by_code = defaultdict(list)
    for c in courses:
        by_code[c["code"]].append(c)
    for code, cs in by_code.items():
        if len(cs) > 1:
            rep.add("info", "shared_course_code", code, "one code, several courses: " +
                    "; ".join(f'{c["course_id"]} {c["title"]}' for c in cs))
    for c in courses:
        if not c["title"]:
            rep.add("error", "course_missing_title", c["code"], "empty title")
        if not c["description"]:
            # Checked by hand for CS 391: PeopleSoft itself has no text (common for topics courses).
            rep.add("review", "course_missing_description", c["code"], "PeopleSoft has no catalog description")
        if not c["section_class_numbers"]:
            rep.add("error", "course_without_sections", c["code"], "listed for the term but no sections returned")
        for n in c["section_class_numbers"]:
            if n not in sections:
                rep.add("error", "dangling_section", c["code"], f"class #{n} not in sections.json")
        if not catalog.has(c["code"]) and not c["administrative"]:
            rep.add("review", "not_in_catalog", c["code"], "offered this term but not listed in the course catalog")
        for n in c["section_class_numbers"]:
            s = sections.get(n)
            if s and s["enrollment_section"] and isinstance(s["credits"], (int, float)) and c["credits_min"] is not None \
                    and not (c["credits_min"] <= s["credits"] <= c["credits_max"]):
                # Real PeopleSoft setups, e.g. ES 302 carries its credit on the lab, not the lecture.
                rep.add("info", "credits_out_of_range", f'{c["code"]}-{s["section"]}',
                        f'section credits {s["credits"]} outside course range {c["credits_min"]}-{c["credits_max"]}')

    # 4. Prerequisites -------------------------------------------------------------------
    check_prerequisites(rep, courses, catalog, extractor)

    # 5. Section sanity ------------------------------------------------------------------
    for nbr, s in sections.items():
        label = f'{s["course_code"]}-{s["section"]}'
        if s["class_status"] != "Active":
            rep.add("info", "inactive_section", label, f'class status {s["class_status"]}')
        for m in s["meetings"]:
            if m["tba"]:
                continue
            if not m["start_time"] or not m["end_time"] or m["start_time"] >= m["end_time"]:
                rep.add("error", "bad_meeting_time", label, f"meeting {m['start_time']}-{m['end_time']}")
            elif not ("07:00" <= m["start_time"] <= "22:00"):
                rep.add("review", "odd_meeting_time", label, f"starts at {m['start_time']}")
            if s["start_date"] and m["start_date"] and not (s["start_date"] <= m["start_date"] <= m["end_date"] <= s["end_date"]):
                rep.add("review", "meeting_outside_section_dates", label,
                        f'meeting {m["start_date"]}..{m["end_date"]} vs section {s["start_date"]}..{s["end_date"]}')
        if not s["enrollment_section"] and s["credits"] not in (0, None):
            rep.add("info", "nonenrollment_with_credit", label, f'non-enrollment section has {s["credits"]} credits')
        if not s["instructors"]:
            rep.add("info", "no_instructor", label, "no instructor listed")

    rep.add("info", "summary", term, f"{len(courses)} courses, {len(sections)} sections; "
            f"Class Search listed {len(other)} sections; {drift} sections had seat counts change since the scrape")
    return rep


def validate_catalog(cat_dir, career: str, delay: float) -> Report:
    """The full catalog: completeness vs. the catalog listing, and consistency with term data."""
    courses = json.loads((cat_dir / "courses.json").read_text())
    client = PeopleSoftClient(delay=delay)
    rep = Report()
    catalog, names = load_catalog(client, career)
    extractor = CourseCodeExtractor(names)
    by_key = {(c["course_id"], c["code"]): c for c in courses}

    # Every listing entry has a record, and the details match the listed version.
    entries = 0
    for subj in names:
        for e in client.catalog_subject_courses(subj, career):
            entries += 1
            if (e["crse_id"], course_code(subj, e["catalog_nbr"])) not in by_key:
                rep.add("error", "missing_catalog_course", course_code(subj, e["catalog_nbr"]),
                        f'catalog lists course {e["crse_id"]} ({e["descr"]}) but there is no record')
    for c in courses:
        if not c["title"]:
            rep.add("error", "course_missing_title", c["code"], "empty title")
        if not c["description"]:
            rep.add("info", "course_missing_description", c["code"], "PeopleSoft has no catalog description")
        if c["catalog_effective_date"] != c["listing_effective_date"]:
            rep.add("review", "effective_date_mismatch", c["code"],
                    f'details are the {c["catalog_effective_date"]} version, listing says {c["listing_effective_date"]}')
    check_prerequisites(rep, courses, catalog, extractor)

    # Term data must agree with the catalog, and offerings' terms_open must match the terms a
    # course actually has sections in (this is what the README says terms_open means).
    compared = ("title", "description", "credits_min", "credits_max", "prerequisites", "attributes", "cross_listings")
    for term_dir in sorted((config.DATA_DIR / "terms").iterdir()):
        term = term_dir.name
        term_courses = json.loads((term_dir / "courses.json").read_text())
        offered = {(c["course_id"], c["code"]) for c in term_courses}
        for tc in term_courses:
            cc = by_key.get((tc["course_id"], tc["code"]))
            if cc is None:
                rep.add("error", "term_course_not_in_catalog", tc["code"], f"offered in {term} but not in the catalog data")
                continue
            for f in compared:
                if tc[f] != cc[f]:
                    rep.add("error", "term_catalog_disagree", tc["code"], f"{f} differs between {term} and catalog data")
        for c in courses:
            primary = next((o for o in c["offerings"] if o["code"] == c["code"]), None)
            if primary is None:
                continue
            if (term in primary["terms_open"]) != ((c["course_id"], c["code"]) in offered):
                rep.add("review", "terms_open_mismatch", c["code"],
                        f"terms_open {'includes' if term in primary['terms_open'] else 'lacks'} {term}, but the course "
                        f"{'has' if (c['course_id'], c['code']) in offered else 'has no'} sections in it")

    rep.add("info", "summary", "catalog", f"{len(courses)} course records for {entries} catalog listing entries")
    return rep


def write_report(rep: Report, term_dir) -> None:
    (term_dir / "validation.json").write_text(json.dumps(rep.issues, indent=2, ensure_ascii=False) + "\n")
    lines = [f"# Validation report: {term_dir.relative_to(config.ROOT)}", ""]
    for sev in ("error", "review", "info"):
        issues = rep.by(sev)
        groups = defaultdict(list)
        for i in issues:
            groups[i["check"]].append(i)
        lines.append(f"## {sev} ({len(issues)})")
        lines.append("")
        for check, items in sorted(groups.items()):
            lines.append(f"### {check} ({len(items)})")
            for i in items:
                extra = {k: v for k, v in i.items() if k not in ("severity", "check", "item", "message")}
                lines.append(f"- **{i['item']}**: {i['message']}" + (f"  \n  `{json.dumps(extra, ensure_ascii=False)}`" if extra else ""))
            lines.append("")
    (term_dir / "validation.md").write_text("\n".join(lines))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    where = ap.add_mutually_exclusive_group(required=True)
    where.add_argument("--term", help="validate data/terms/<term>")
    where.add_argument("--dir", help="validate another output directory, e.g. data/samples/2268-CS")
    where.add_argument("--catalog", action="store_true", help="validate data/catalog")
    ap.add_argument("--career", default=config.DEFAULT_CAREER)
    ap.add_argument("--delay", type=float, default=0.75)
    args = ap.parse_args()
    if args.catalog:
        term_dir = config.DATA_DIR / "catalog"
    else:
        term_dir = (config.ROOT / args.dir).resolve() if args.dir else config.DATA_DIR / "terms" / args.term
    try:
        rep = (validate_catalog if args.catalog else validate)(term_dir, args.career, args.delay)
    except AuthExpired as e:
        sys.exit(str(e))
    write_report(rep, term_dir)
    counts = defaultdict(lambda: defaultdict(int))
    for i in rep.issues:
        counts[i["severity"]][i["check"]] += 1
    for sev in ("error", "review", "info"):
        print(f"{sev}: " + (", ".join(f"{k}={v}" for k, v in sorted(counts[sev].items())) or "none"))
    print(f"Report: {(term_dir / 'validation.md').relative_to(config.ROOT)}")


if __name__ == "__main__":
    main()
