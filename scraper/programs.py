"""Scrape program (major/minor) requirement templates from PeopleSoft's What-If report.

PeopleSoft never exposes requirements on their own: the advisement engine only renders
them *evaluated against a student record*. What-If lets us run that engine against any
program, so we ask for a program, then strip the personal overlay and keep the template.

    python -m scraper.programs --list                 # what's available
    python -m scraper.programs --plan CS --plan MATH  # specific programs
    python -m scraper.programs --majors               # all majors

Each run writes an academic-advisement record to your PeopleSoft account (that's what
db_seq is), so reports are cached in data/raw/whatif/ and never re-requested. The engine
evaluates three programs at a time, so the plans are batched in threes.
"""

import argparse
import json
import re
import sys
from datetime import datetime, timezone

from . import config
from .client import AuthExpired, PeopleSoftClient, decode_embedded_json
from .normalize import Catalog, CourseCodeExtractor
from .scrape import log, write

WHAT_IF = f"{config.HOST}/psc/SA8PROD/EMPLOYEE/SA/s/WEBLIB_HCX_RE.H_WHAT_IF.FieldFormula.IScript_"
# The form allows "up to three scenarios" and the server always reads exactly three rows.
SCENARIOS_PER_RUN = 3
PLAN_TYPES = {"MAJ": "major", "MIN": "minor", "CON": "concentration", "DEG": "degree"}

# Personal progress that must never reach a shared template. Checked as dict *keys*,
# not as substrings: "grade" legitimately appears in requirement text ("a grade of C-").
PERSONAL_FIELDS = {
    "satisfied", "status", "rl_satisfied", "rl_status", "rl_units_taken", "rl_units_needed",
    "rl_in_progress", "req_count", "req_satisfied", "crse_percent", "units_percent",
    "gpa_percent", "graph_data", "grade", "is_taken", "is_in_progress", "is_in_cart",
    "is_in_planner", "is_transfer", "is_what_if",
}


def personal_keys(node) -> list[str]:
    """Any personal field names anywhere in a structure."""
    if isinstance(node, dict):
        found = [k for k in node if k in PERSONAL_FIELDS]
        for v in node.values():
            found += personal_keys(v)
        return found
    if isinstance(node, list):
        return [k for item in node for k in personal_keys(item)]
    return []
_SATISFIED_PREFIX = re.compile(r"^\s*(not\s+)?satisfied:\s*", re.I)
# "Courses: 9 required, 1 taken, 8 needed" - only the first number is part of the template.
_COURSES_REQUIRED = re.compile(r"Courses:\s*(\d+)\s*required", re.I)


def clean_text(html: str | None) -> str:
    """HTML blob -> plain text, minus the 'Not Satisfied:' progress prefix."""
    text = re.sub(r"<[^>]+>", " ", html or "").replace("&nbsp;", " ")
    return _SATISFIED_PREFIX.sub("", re.sub(r"\s+", " ", text).strip()).strip()


def list_plans(client: PeopleSoftClient, career: str, term: str) -> tuple[str, list[dict]]:
    """The academic programs and plans this career can simulate."""
    data = client._get_json(WHAT_IF + "WhatIfAcadProgs", {"acad_career": career, "term": term})
    row = data["program_rows"][0]
    return row.get("default_program", "LA"), row["plans"]


def run_report(client: PeopleSoftClient, plans: list[str], career: str, term: str, program: str,
               filler: str = "BA") -> str:
    """Ask the advisement engine to evaluate these plans. Returns the report's db_seq.

    The server reads exactly SCENARIOS_PER_RUN rows every time, so a short batch is
    padded with a harmless plan whose groups we then ignore.
    """
    client._get_text(WHAT_IF + "Main", {})  # refresh the CSRF cookie; it rotates
    padded = list(plans)
    while len(padded) < SCENARIOS_PER_RUN:
        padded.append(filler if filler not in padded else f"{filler}-{len(padded)}")
    rows = [{"acad_prog": program, "acad_plan": plan, "acad_sub_plan": "NA"} for plan in padded]
    response = client.session.post(
        WHAT_IF + "WhatIf",
        params={"acad_career": career, "term": term, "postDataBin": "y"},
        data=json.dumps({"program_rows": rows, "courses": []}).encode(),
        headers={
            "X-CSRF-Token": client.session.cookies.get("CSRFCookie") or "",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        timeout=300,
    )
    body = response.json()
    if "rpt_rqst" not in body:
        raise RuntimeError(f"What-If refused {plans}: {response.text[:200]}")
    return body["rpt_rqst"][0]["db_seq"]


def fetch_report(client: PeopleSoftClient, db_seq: str, career: str, tscrpt_type: str = "AAWIF") -> dict:
    return client._get_json(WHAT_IF + "ViewWhatIf",
                            {"acad_career": career, "tscrpt_type": tscrpt_type, "db_seq": str(db_seq)})


def catalog_tools() -> tuple[Catalog, CourseCodeExtractor]:
    """Course catalog + code extractor, for reading course codes out of requirement prose.

    PeopleSoft has no endpoint for "courses that satisfy this requirement": DegreeProgressCrs
    returns the *student's* courses mapped to lines, which is personal data. So codes come
    from the rule text, checked against the catalog we already scraped.
    """
    catalog_dir = config.DATA_DIR / "catalog"
    subjects = {s["code"]: s["name"] for s in json.loads((catalog_dir / "subjects.json").read_text())}
    numbers: dict[str, list[str]] = {}
    for course in json.loads((catalog_dir / "courses.json").read_text()):
        numbers.setdefault(course["subject"], []).append(course["catalog_number"])
    return Catalog(numbers), CourseCodeExtractor(subjects)


def extract_template(report: dict, plan: str, name: str, plan_type: str, program: str,
                     career: str, term: str, catalog: Catalog, extractor: CourseCodeExtractor) -> dict | None:
    """One program's requirement template, with the student's progress stripped out."""
    groups = [g for g in report.get("groups", []) if g.get("acad_plan") == plan]
    if not groups:
        return None

    requirements = []
    for group in groups:
        for req in group.get("requirements", []):
            text = clean_text(req.get("status"))
            if not text:
                continue  # a line whose only content was progress
            mentioned = [catalog.resolve(c) or c for c in extractor.extract(text)]
            requirements.append({
                "line": req.get("rq_line_nbr") or None,
                "text": text,
                "units_required": req.get("rl_units_required"),
                # Course codes named in the rule text, resolved against the catalog. The rule
                # itself lives in `text` - "three 300-level courses" names no codes at all.
                "mentioned_course_codes": mentioned,
                "requirement_id": req.get("requirement") or None,
                "requirement_group": req.get("rqrmnt_group") or None,
            })

    courses_required = None
    for group in groups:
        m = _COURSES_REQUIRED.search(group.get("requirements_descr") or "")
        if m:
            courses_required = int(m.group(1))
            break

    return {
        "code": plan,
        "name": name,
        "type": plan_type,
        "program": program,
        "career": career,
        # Requirements are versioned by catalog year; this is the term they were evaluated for.
        "requirement_term": term,
        "courses_required": courses_required,
        "requirements": requirements,
        "source": "PeopleSoft academic advisement (What-If report)",
        "scraped_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def slug(name: str, code: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return f"{base}-{code.lower()}" if base else code.lower()


def scrape_programs(career: str, wanted: list[str], majors_only: bool, delay: float, refresh: bool) -> None:
    client = PeopleSoftClient(delay=delay, use_cache=not refresh)
    boot = decode_embedded_json(client._get_text(WHAT_IF + "Main", {}))
    term = boot["term"]  # the student's own requirement term (their catalog year)
    program, plans = list_plans(client, career, term)
    by_code = {p["acad_plan"]: p for p in plans}

    if wanted:
        targets = [by_code[c] for c in wanted if c in by_code]
        missing = [c for c in wanted if c not in by_code]
        if missing:
            log(f"unknown plans ignored: {missing}")
    elif majors_only:
        targets = [p for p in plans if p["acad_plan_type"] == "MAJ"]
    else:
        targets = [p for p in plans if p["acad_plan_type"] in ("MAJ", "MIN")]

    catalog, extractor = catalog_tools()
    out_dir = config.DATA_DIR / "programs"
    out_dir.mkdir(parents=True, exist_ok=True)
    write(out_dir / "programs.json",
          [{"code": p["acad_plan"], "name": p["descr"],
            "type": PLAN_TYPES.get(p["acad_plan_type"], p["acad_plan_type"].lower())}
           for p in sorted(plans, key=lambda p: (p["acad_plan_type"], p["acad_plan"]))])
    log(f"{len(plans)} plans available; scraping {len(targets)} (term {term})")

    written = 0
    for start in range(0, len(targets), SCENARIOS_PER_RUN):
        batch = targets[start:start + SCENARIOS_PER_RUN]
        codes = [p["acad_plan"] for p in batch]
        cache_key = f"whatif/{'_'.join(sorted(codes))}_{term}"
        report = client._read_cache(cache_key)
        if report is None:
            db_seq = run_report(client, codes, career, term, program)
            report = fetch_report(client, db_seq, career)
            client._write_cache(cache_key, report)
            log(f"  ran What-If for {codes} -> db_seq {db_seq}")
        else:
            log(f"  cached report for {codes}")


        for plan in batch:
            template = extract_template(report, plan["acad_plan"], plan["descr"],
                                        PLAN_TYPES.get(plan["acad_plan_type"], "program"),
                                        program, career, term, catalog, extractor)
            if template is None:
                log(f"    ! no requirements returned for {plan['acad_plan']}")
                continue
            leaked = personal_keys(template)
            if leaked:
                sys.exit(f"refusing to write {plan['acad_plan']}: personal fields leaked {leaked}")
            write(out_dir / f"{slug(plan['descr'], plan['acad_plan'])}.json", template)
            written += 1
            log(f"    {plan['acad_plan']}: {len(template['requirements'])} requirement lines")

    log(f"Wrote {written} program templates to {out_dir.relative_to(config.ROOT)}/")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--career", default=config.DEFAULT_CAREER)
    ap.add_argument("--plan", action="append", default=[], help="plan code, e.g. CS; repeatable")
    ap.add_argument("--majors", action="store_true", help="all majors (default: majors and minors)")
    ap.add_argument("--list", action="store_true", help="list plans and exit")
    ap.add_argument("--delay", type=float, default=1.0)
    ap.add_argument("--refresh", action="store_true", help="ignore cached reports (re-runs What-If)")
    args = ap.parse_args()

    try:
        if args.list:
            client = PeopleSoftClient(delay=args.delay)
            boot = decode_embedded_json(client._get_text(WHAT_IF + "Main", {}))
            _, plans = list_plans(client, args.career, boot["term"])
            for p in sorted(plans, key=lambda p: (p["acad_plan_type"], p["acad_plan"])):
                print(f"{p['acad_plan_type']:5} {p['acad_plan']:10} {p['descr']}")
            return
        scrape_programs(args.career, args.plan, args.majors, args.delay, args.refresh)
    except AuthExpired as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
