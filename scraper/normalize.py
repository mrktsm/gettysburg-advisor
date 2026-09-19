"""Turn raw PeopleSoft/HighPoint payloads into clean course and section records.

Only course/section facts are kept. Per-student fields in the raw payloads
(isEnrolled, isInCart, grades, ...) are dropped here.
"""

import re
from datetime import datetime

DAY_NAMES = {"Mo": "Mon", "Tu": "Tue", "We": "Wed", "Th": "Thu", "Fr": "Fri", "Sa": "Sat", "Su": "Sun"}
# PeopleSoft CLASS_STAT codes.
CLASS_STATUS = {"A": "Active", "X": "Cancelled", "S": "Stop Further Enrollment", "T": "Tentative"}


def course_code(subject: str, catalog_nbr: str) -> str:
    return f"{subject.strip()} {catalog_nbr.strip()}"


def _iso_date(mmddyyyy: str | None) -> str | None:
    if not mmddyyyy:
        return None
    return datetime.strptime(mmddyyyy, "%m/%d/%Y").date().isoformat()


def _hhmm(ps_time: str | None) -> str | None:
    """'09.50.00.000000' -> '09:50'."""
    if not ps_time:
        return None
    hh, mm = ps_time.split(".")[:2]
    return f"{hh}:{mm}"


def _clean(s: str | None) -> str | None:
    if s is None:
        return None
    s = s.replace("\r", "").strip()
    return s if re.search(r"\w", s) else None


# -- prerequisites ---------------------------------------------------------------

_REQ_WORD = r"(?i:(?:pre|co)-?req(?:uisite)?s?(?:\(s\))?)"
_PREREQ_LABEL = re.compile(r"^\s*(?i:pre-?req(?:uisite)?s?(?:\(s\))?)\s*[:\-\u2013\u2014]?\s*")
_COREQ_LABEL = re.compile(r"^\s*(?i:co-?req(?:uisite)?s?(?:\(s\))?)\s*[:\-\u2013\u2014]?\s*")
# A "Prerequisite" label anywhere: "Econ 301 pre-requisite: X", "ES 263 pre-req is X",
# "Pre-Req for PHY/CHEM 358: X", or trailing: "SPAN 304 Prerequisite".
_PREREQ_ANYWHERE = re.compile(
    r"\b(?i:pre-?req(?:uisite)?s?(?:\(s\))?)(?:\s+for\s+[^:]{1,40}:)?\s*(?:[:\-\u2013\u2014]|\bis\b)?\s*")
# Clauses like "ECON 350 recommended" / "CIMS 101 is recommended" aren't requirements.
_RECOMMENDED = re.compile(r"[^.;]*\brecommend\w*[^.;]*[.;]?", re.I)
# "Prerequisite: X." / "Prerequisites- X." / "Pre-Req: X." / "Corequisite: X." up to the end of the
# sentence. The separator is required, so "Prerequisite for other coursework." doesn't match.
_REQ_SENTENCE = re.compile(rf"\b({_REQ_WORD})\s*[:\-\u2013\u2014]\s*(.+?)(?=\.\s+[A-Z]|\s*\n|\.?\s*$)", re.S)
# "ECON 371 and MGT 371 are cross-listed." Stripped first: in PP 251 it follows the
# prerequisite with no period ("Prerequisite: PP 221 PP 251 and PHP 251 are cross-listed.").
_CROSS_LISTED = re.compile(
    r"[A-Z][A-Z_]+ ?\d{3}\S*(?:\s*(?:,|and|&)\s*[A-Z][A-Z_]+ ?\d{3}\S*)+\s+(?:are|is) cross-?listed\.?", re.I)
_NO_PREREQ = re.compile(r"\bNo prerequisites?\b", re.I)
_COREQ_PROSE = re.compile(r"[^.]*\bco-?requisite[^.]*\.?", re.I)
# "Students that have received credit for CS 111 may not receive credit for CS 107."
_EXCLUSION = re.compile(
    r"[^.]*\b(?:(?:may|can|will|do|does) ?not (?:also )?receive credit|cannot (?:also )?receive credit|"
    r"credit (?:will )?not be (?:given|granted)|not open to students who have)[^.]*\.?", re.I)

# Names that prerequisite prose uses for a subject besides its official code/name.
SUBJECT_ALIASES = {"german": "GER", "italian": "ITAL", "calculus": "MATH", "phys": "PHY"}
# Subjects that were split or renamed: "Music 142" now lives under MUS_CLAS; HS 309's
# "HS 209 and HES 210" uses the old Health Sciences code; WGS 300's enforced "WS120" is
# the catalog's "WGS 120"; ARTS 351's enforced "VAS 251, 252" is the catalog's "ARTS 251 and 252".
SUBJECT_FAMILIES = [("MUSIC", "MUS_CLAS", "MUS_ENS"), ("HS", "HES"), ("WGS", "WS"), ("ARTS", "VAS")]
# All-caps words that aren't subject codes ("Math 211 AND 225").
_CAPS_STOPWORDS = {"AND", "OR", "NOT", "THE", "OF", "IN", "TO", "FOR", "WITH", "ANY", "ONE", "TWO", "BOTH",
                   "EITHER", "PLUS", "ALSO", "AT", "LEVEL", "OR", "BY", "ON"}


def _one_line(s: str) -> str | None:
    return " ".join(s.split()).rstrip(".") or None


def extract_catalog_prereq_text(description: str | None) -> dict:
    """Pull prerequisite / corequisite / credit-exclusion sentences out of the catalog prose."""
    description = _CROSS_LISTED.sub("", description or "")
    out = {"prerequisite_text": None, "corequisite_text": None, "exclusion_text": None}
    for label, text in _REQ_SENTENCE.findall(description):
        field = "corequisite_text" if label.lower().startswith("co") else "prerequisite_text"
        out[field] = _one_line(text)
    if not out["prerequisite_text"] and _NO_PREREQ.search(description):
        out["prerequisite_text"] = "none"
    if not out["corequisite_text"]:
        # Unlabelled prose, e.g. "Math 111 can be taken concurrently as a co-requisite."
        m = _COREQ_PROSE.search(description)
        if m:
            out["corequisite_text"] = _one_line(m.group(0))
    m = _EXCLUSION.search(description)
    if m:
        out["exclusion_text"] = _one_line(m.group(0))
    return out


_GLUED_CODE = re.compile(r"\b([A-Z]{2,5})(\d{3})\b")


class CourseCodeExtractor:
    """Best-effort: find course codes like 'CS 111' or 'Computer Science 111 or 112' in text.

    A bare 3-digit number binds to the most recent subject, so 'CS 111, 112' gives both.
    AND/OR logic is not modeled; keep the raw text alongside these codes.
    """

    def __init__(self, subjects: dict[str, str]):
        self.codes = set(subjects)
        # "MUS-CLAS 205" / "MUS CLAS 205" are MUS_CLAS.
        variants = {code.replace("_", sep).lower(): code for code in subjects if "_" in code for sep in ("-", " ")}
        self.name_to_code = {name.lower(): code for code, name in subjects.items()} | SUBJECT_ALIASES | variants
        alternatives = sorted(list(self.name_to_code) + list(subjects), key=len, reverse=True)
        subject_alt = "|".join(map(re.escape, alternatives))
        # "300-level" is not a course, and neither is the 200 in "200 or 300-level".
        not_level = r"(?!-?\s?level)(?!\s*(?:or|and|to|,|/|-)\s*\d{3}\s*-?\s?level)"
        self.token = re.compile(
            rf"(?i:\b(?P<subj>{subject_alt})\b)"
            # An all-caps code we don't know (e.g. "PHYS 110") still starts a new subject,
            # so its number can't attach to the previous one.
            rf"|\b(?P<caps>[A-Z]{{2,8}})\b(?=\s?\d{{3}})"
            rf"|(?<![.\d])\b(?P<lo>\d{{3}})\s*[-\u2013]\s*(?P<hi>\d{{3}})\b{not_level}"
            # Catalog numbers can carry suffixes: "107-I", "204-GC", "112-BM".
            rf"|(?<![.\d])\b(?P<num>\d{{3}}(?:-[A-Z]{{1,2}}){{0,2}}[A-Z]?)\b{not_level}")

    def extract(self, text: str | None, default_subject: str | None = None) -> list[str]:
        return self.scan(text, default_subject)[0]

    def scan(self, text: str | None, default_subject: str | None = None) -> tuple[list[str], list[str]]:
        """Returns (course codes, numbers that had no subject to attach to).

        Handles "ARTS141" (no space), "ECON/MGT 267" (both subjects get the number),
        "101-102" (both) vs. "201-239" (a range; skipped). Numbers before any subject
        attach to `default_subject`: in a POL course, "101, 102" means POL 101, POL 102.
        """
        text = _GLUED_CODE.sub(r"\1 \2", text or "")
        found, unbound = [], []
        current = [default_subject] if default_subject else []
        last_subject_end = None

        def add(number: str):
            if not current:
                unbound.append(number)
            for subject in current:
                if f"{subject} {number}" not in found:
                    found.append(f"{subject} {number}")

        for m in self.token.finditer(text):
            if m.group("caps") in _CAPS_STOPWORDS:
                continue
            if m.group("subj") or m.group("caps"):
                s = m.group("subj") or m.group("caps")
                if m.group("caps"):
                    subject = s
                elif s.upper() in self.codes:
                    # Short codes (AS, IS, ...) collide with English words, so require caps.
                    if len(s) <= 2 and not s.isupper():
                        continue
                    subject = s.upper()
                else:
                    subject = self.name_to_code[s.lower()]
                slash_joined = last_subject_end is not None and text[last_subject_end:m.start()].strip() == "/"
                current = current + [subject] if slash_joined else [subject]
                last_subject_end = m.end()
            elif m.group("lo"):
                last_subject_end = None
                if int(m.group("hi")) - int(m.group("lo")) == 1:  # a sequence like 101-102
                    add(m.group("lo"))
                    add(m.group("hi"))
            else:
                last_subject_end = None
                before, after = text[max(0, m.start() - 8):m.start()], text[m.end():m.end() + 30]
                if re.search(r"\b(?:one|two|three|a|an|any|1|2|3)\s+$", before, re.I) and \
                        re.match(r"\s+[A-Za-z]+\s+courses?\b", after):
                    continue  # "one 200 Anthropology course" is a level (ANTH 325)
                add(m.group("num").upper())
        return found, unbound


class Catalog:
    """Course numbers that exist in the current course catalog, per subject."""

    def __init__(self, numbers_by_subject: dict[str, list[str]]):
        self.numbers = numbers_by_subject

    def has(self, code: str) -> bool:
        subject, _, number = code.partition(" ")
        for entry in self.numbers.get(subject, []):
            if entry == number:
                return True
            lo, dash, hi = entry.partition("-")  # catalog ranges like "450-475"
            if dash and lo.isdigit() and hi.isdigit() and number[:3].isdigit() and int(lo) <= int(number[:3]) <= int(hi):
                return True
        return False

    def resolve(self, code: str) -> str | None:
        """The catalog code this refers to, or None if it isn't in the catalog."""
        subject, _, number = code.partition(" ")
        base = number[:3]  # "204-GC" -> "204" if only the plain number exists
        for n in dict.fromkeys([number, base]):
            if self.has(f"{subject} {n}"):
                return f"{subject} {n}"
            for family in SUBJECT_FAMILIES:
                if subject in family:
                    for alt in family:
                        if alt != subject and self.has(f"{alt} {n}"):
                            return f"{alt} {n}"
        return None


def classify_enforced(text: str | None, own_code: str, extractor: CourseCodeExtractor) -> tuple[str | None, str | None]:
    """PeopleSoft's enforced requirement text is one of several kinds of rule.
    Returns (type, text with any 'Prerequisite:' label removed)."""
    if not text:
        return None, None
    if _EXCLUSION.search(text):
        return "credit_exclusion", text
    if m := _COREQ_LABEL.match(text):
        return "corequisite", text[m.end():]
    if m := _PREREQ_ANYWHERE.search(text):
        after = text[m.end():].strip()
        # Text before a mid-sentence label names the course itself ("EDUC 260/360 Pre-Req ...").
        return "prerequisite", after if after else text[:m.start()]
    # Unlabelled, e.g. "MUS_CLAS 205" vs. "Sophomores, Juniors or Seniors" / "SPAN 101 Placement".
    if [c for c in extractor.extract(text) if c != own_code]:
        return "prerequisite", text
    return "restriction", text


# -- courses -----------------------------------------------------------------------

def normalize_course(course_id: str, details: dict, listed_subject: str, listed_catalog_nbr: str,
                     extractor: CourseCodeExtractor, catalog: Catalog | None = None) -> dict:
    offerings = [
        {
            "code": course_code(o["subject"], o["catalog_nbr"]),
            "subject": o["subject"].strip(),
            "catalog_number": o["catalog_nbr"].strip(),
            "offer_number": o["crse_offer_nbr"],
            "academic_org": o.get("acad_org"),
            "academic_group": o.get("acad_group"),
            "career": o.get("acad_career"),
            "campus": o.get("campus"),
            "enrollment_requirement": _clean(o.get("req_group")),
            "terms_open": [t["strm"] for t in o.get("open_terms", [])],
        }
        for o in details.get("offerings", [])
    ]
    code = course_code(listed_subject, listed_catalog_nbr)
    primary = next((o for o in offerings if o["code"] == code), offerings[0] if offerings else {})
    description = _clean(details.get("descrlong"))
    cat = extract_catalog_prereq_text(description)
    enforced = primary.get("enrollment_requirement")
    enforced_type, enforced_body = classify_enforced(enforced, code, extractor)

    unresolved: list[str] = []
    recommended_texts = [m.group(0) for t in (enforced_body, cat["prerequisite_text"]) if t for m in _RECOMMENDED.finditer(t)]

    def required_part(text: str | None) -> str | None:
        return _RECOMMENDED.sub(" ", text) if text else None

    def codes_in(*texts: str | None) -> list[str]:
        out = []
        for t in filter(None, texts):
            for c in extractor.extract(t, default_subject=listed_subject):
                resolved = catalog.resolve(c) if catalog else c
                if resolved is None:
                    if c not in unresolved:
                        unresolved.append(c)
                elif resolved != code and resolved not in out:
                    out.append(resolved)
        return out

    prerequisites = {
        # Enforced by PeopleSoft at enrollment (its "requirement group"); treat as authoritative.
        "enforced_text": enforced,
        # prerequisite | corequisite | credit_exclusion | restriction (standing, major, placement...)
        "enforced_type": enforced_type,
        # Sentences from the catalog description; can differ from what's enforced.
        "catalog_prerequisite_text": cat["prerequisite_text"],
        "catalog_corequisite_text": cat["corequisite_text"],
        "catalog_exclusion_text": cat["exclusion_text"],
        # Course codes named in the texts above, checked against the course catalog.
        # No AND/OR/"other than" logic: read the texts for that.
        "prerequisite_course_codes": codes_in(required_part(enforced_body) if enforced_type == "prerequisite" else None,
                                              required_part(cat["prerequisite_text"])),
        # From "... recommended" clauses; not required.
        "recommended_course_codes": codes_in(*recommended_texts),
        "corequisite_course_codes": codes_in(enforced_body if enforced_type == "corequisite" else None,
                                             cat["corequisite_text"]),
        "credit_exclusion_course_codes": codes_in(enforced_body if enforced_type == "credit_exclusion" else None,
                                                  cat["exclusion_text"]),
    }
    # Named in the texts but not in the current catalog: usually retired or renumbered courses.
    prerequisites["unresolved_course_codes"] = unresolved

    return {
        "code": code,
        "course_id": course_id,
        "subject": listed_subject,
        "catalog_number": listed_catalog_nbr,
        "title": details.get("course_title"),
        "description": description,
        "credits_min": details.get("units_minimum"),
        "credits_max": details.get("units_maximum"),
        "grading_basis": details.get("grading_basis_descr"),
        "components": [{"type": c["descr"], "optional": c.get("optional") == "Y"} for c in details.get("components", [])],
        "attributes": [
            {
                "attribute": a["crse_attribute"],
                "attribute_descr": a.get("crse_attribute_descr"),
                "value": a["crse_attribute_value"],
                "value_descr": a.get("crse_attribute_value_descr"),
            }
            for a in details.get("attributes", [])
        ],
        "prerequisites": prerequisites,
        "cross_listings": [o["code"] for o in offerings if o["code"] != code],
        # Placeholder records such as WW 104 "Off-Campus" (study abroad), not real classes.
        "administrative": any(o["academic_org"] == "Administrative" for o in offerings),
        "offerings": offerings,
        "catalog_effective_date": details.get("effdt"),
    }


# -- sections ----------------------------------------------------------------------

def _is_placeholder(name: str | None) -> bool:
    return (name or "").strip().lower() in ("to be announced", "tba", "staff")


def _location(facility_descr: str | None, room: str | None) -> str | None:
    """facility_descr is cut at 30 chars and often has a room-type suffix
    ('Glatfelter Hall 201 Computer L', 'Glatfelter Hall 112(lLinuxOper'); keep up to the room number."""
    facility = _clean(facility_descr)
    if not facility or facility == "TBA":
        return None
    if room:
        m = re.match(rf"^(.*?\b{re.escape(room)})\b", facility)
        if m:
            return m.group(1)
    return re.sub(r"\s*\(.*$", "", facility)


def _meeting(m: dict) -> dict:
    days_raw = m.get("days") or ""
    days = [days_raw[i:i + 2] for i in range(0, len(days_raw), 2)]
    days_known = bool(days) and all(d in DAY_NAMES for d in days)
    times_known = bool(m.get("start_time")) and bool(m.get("end_time")) and m.get("start_time") != m.get("end_time")
    # TBA if the days or the times aren't set yet; known days are kept (ECON 420: "TuTh", time TBA).
    tba = not (days_known and times_known)
    room = _clean(m.get("room"))
    return {
        "tba": tba,
        "days": [DAY_NAMES[d] for d in days] if days_known else [],
        "start_time": None if tba else _hhmm(m.get("start_time")),
        "end_time": None if tba else _hhmm(m.get("end_time")),
        "building_code": _clean(m.get("bldg_cd")),
        "room": room,
        "location": _location(m.get("facility_descr"), room),
        "facility_id": None if m.get("facility_id") == "TBA" else _clean(m.get("facility_id")),
        "instructor": None if _is_placeholder(m.get("instructor")) else _clean(m.get("instructor")),
        "start_date": _iso_date(m.get("start_dt")),
        "end_date": _iso_date(m.get("end_dt")),
    }


def _section_attributes(s: dict) -> list[dict]:
    out = []
    for pair in filter(None, (s.get("crse_attr_value") or "").split(",")):
        attr, _, value = pair.partition("-")
        out.append({"attribute": attr, "value": value})
    return out


def _components(html: str | None) -> list[str]:
    """'<table ...><tr><td>Laboratory Required, Lecture Required</td></tr></table>' -> list."""
    text = re.sub(r"<[^>]+>", ",", html or "")
    return [c.strip() for c in text.split(",") if c.strip()]


def _to_number(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return v
    return int(f) if f.is_integer() else f


def normalize_section(s: dict, term: str, term_name: str | None, details: dict | None = None) -> dict:
    rec = {
        "term": term,
        "term_name": term_name,
        "class_number": s["class_nbr"],
        "course_code": course_code(s["subject"], s["catalog_nbr"]),
        "course_id": s["crse_id"],
        "section": s["class_section"],
        "title": s.get("descr"),
        "topic": _clean(s.get("topic")),
        "component": s.get("component"),
        "section_type": s.get("section_type"),
        "credits": _to_number(s.get("units")),
        # Enrollment status (Open/Closed/Wait List) vs. whether the class is running at all.
        "status": s.get("enrl_stat_descr"),
        "class_status": CLASS_STATUS.get(s.get("class_stat"), s.get("class_stat")),
        # False for sections you don't enroll in directly, e.g. a 0-credit lab that is
        # picked alongside a lecture section of the same course.
        "enrollment_section": s.get("class_type") == "E",
        "session": s.get("session"),
        "session_code": s.get("session_code"),
        "printed_in_schedule": s.get("schedule_print") == "Y",
        "capacity": s.get("class_capacity"),
        "enrolled": s.get("enrollment_total"),
        "seats_available": s.get("enrollment_available"),
        "waitlist_capacity": s.get("wait_cap"),
        "waitlist_total": s.get("wait_tot"),
        # Empty when PeopleSoft says "To Be Announced".
        "instructors": [i["name"] for i in s.get("instructors", []) if i.get("name") and not _is_placeholder(i["name"])],
        "meetings": [_meeting(m) for m in s.get("meetings", [])],
        "start_date": _iso_date(s.get("start_dt")),
        "end_date": _iso_date(s.get("end_dt")),
        "attributes": _section_attributes(s),
        "combined_section": s.get("combined_section", False),
        # Seats held for a group, e.g. {"group": "Juniors, Sophomore, First Year", "capacity": 16, "enrolled": 14}
        "reserved_seats": [
            {"group": r.get("descr"), "capacity": r.get("enrl_cap"), "enrolled": r.get("enrl_tot")}
            for r in s.get("reserve_caps", [])
        ],
    }
    if details is not None:
        enr = details.get("enrollment_information", {})
        cd = details.get("class_details", {})
        notes = details.get("notes", {})
        materials = details.get("materials", {})
        rec["details"] = {
            # e.g. ["Laboratory Required", "Lecture Required"]: components a student must take together.
            "required_components": _components(cd.get("class_components")),
            "class_notes": _clean(notes.get("class_notes")),
            "subject_notes": _clean(notes.get("subject_notes")),
            "add_consent": _clean(enr.get("add_consent")),
            "drop_consent": _clean(enr.get("drop_consent")),
            "enrollment_requirements": _clean(enr.get("enroll_requirements")),
            "requirement_designation": _clean(enr.get("requirement_desig")),
            "class_attributes_text": _clean(enr.get("class_attributes")),
            "grading_basis": _clean(cd.get("grading_basis")),
            "instruction_mode": _clean(cd.get("instruction_mode")),
            "textbooks": _clean(materials.get("textbooks_message")),
        }
    return rec
