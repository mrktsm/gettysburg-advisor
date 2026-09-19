"""Turn raw PeopleSoft/HighPoint payloads into clean course and section records.

Only course/section facts are kept. Per-student fields in the raw payloads
(isEnrolled, isInCart, grades, ...) are dropped here.
"""

import re
from datetime import datetime

DAY_NAMES = {"Mo": "Mon", "Tu": "Tue", "We": "Wed", "Th": "Thu", "Fr": "Fri", "Sa": "Sat", "Su": "Sun"}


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

_PREREQ_LABEL = re.compile(r"\bprerequisites?(?:\(s\))?\s*:?", re.I)
_PREREQ_SENTENCE = re.compile(r"\b((?:Pre|Co)-?requisites?(?:\(s\))?)\s*:\s*(.+?)(?=\.\s+[A-Z]|\.?\s*$)", re.S)


def extract_catalog_prereq_text(description: str | None) -> dict:
    """Pull 'Prerequisite: ...' / 'Corequisite: ...' sentences out of the catalog prose."""
    out = {"prerequisite_text": None, "corequisite_text": None}
    for label, text in _PREREQ_SENTENCE.findall(description or ""):
        field = "corequisite_text" if label.lower().startswith("co") else "prerequisite_text"
        out[field] = " ".join(text.split()).rstrip(".") or None
    return out


class CourseCodeExtractor:
    """Best-effort: find course codes like 'CS 111' or 'Computer Science 111 or 112' in text.

    A bare 3-digit number binds to the most recent subject, so 'CS 111, 112' gives both.
    AND/OR logic is not modeled; keep the raw text alongside these codes.
    """

    def __init__(self, subjects: dict[str, str]):
        self.name_to_code = {name.lower(): code for code, name in subjects.items()}
        names = sorted(subjects.values(), key=len, reverse=True)
        codes = sorted(subjects.keys(), key=len, reverse=True)
        subject_alt = "|".join([re.escape(n) for n in names] + [re.escape(c) for c in codes])
        self.token = re.compile(rf"\b(?P<subj>{subject_alt})\b|\b(?P<num>\d{{3}}[A-Z]?)\b(?!-?\s?level)", re.I)
        self.codes = set(subjects)

    def extract(self, text: str | None) -> list[str]:
        found, current = [], None
        for m in self.token.finditer(text or ""):
            if m.group("subj"):
                s = m.group("subj")
                if s.upper() in self.codes:
                    # Short codes (AS, IS, ...) collide with English words, so require caps.
                    if len(s) <= 2 and not s.isupper():
                        continue
                    current = s.upper()
                else:
                    current = self.name_to_code.get(s.lower())
            elif current:
                code = f"{current} {m.group('num').upper()}"
                if code not in found:
                    found.append(code)
        return found


# -- courses -----------------------------------------------------------------------

def normalize_course(course_id: str, details: dict, listed_subject: str, listed_catalog_nbr: str,
                     extractor: CourseCodeExtractor) -> dict:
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
    catalog_text = extract_catalog_prereq_text(description)
    enforced = primary.get("enrollment_requirement")
    # req_group text isn't always a prerequisite (e.g. "may not receive credit for ..."),
    # so only mine course codes from the part labelled as one.
    enforced_prereq = _PREREQ_LABEL.split(enforced, maxsplit=1)[1] if enforced and _PREREQ_LABEL.search(enforced) else None
    mentioned = extractor.extract(" ".join(filter(None, [enforced_prereq, catalog_text["prerequisite_text"]])))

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
        "prerequisites": {
            # Enforced by PeopleSoft at enrollment (the "requirement group"). Usually a
            # prerequisite, sometimes another restriction; treat this text as authoritative.
            "enforced_text": enforced,
            # Prose from the catalog description; may mention things that aren't enforced.
            "catalog_text": catalog_text["prerequisite_text"],
            "corequisite_text": catalog_text["corequisite_text"],
            # Every course code mentioned in the prerequisite text. No AND/OR/"other than" logic.
            "mentioned_course_codes": [c for c in mentioned if c != code],
        },
        "cross_listings": [o["code"] for o in offerings if o["code"] != code],
        "offerings": offerings,
        "catalog_effective_date": details.get("effdt"),
    }


# -- sections ----------------------------------------------------------------------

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
    tba = not days or any(d not in DAY_NAMES for d in days)
    room = _clean(m.get("room"))
    return {
        "tba": tba,
        "days": [] if tba else [DAY_NAMES[d] for d in days],
        "start_time": _hhmm(m.get("start_time")),
        "end_time": _hhmm(m.get("end_time")),
        "building_code": _clean(m.get("bldg_cd")),
        "room": room,
        "location": _location(m.get("facility_descr"), room),
        "facility_id": None if m.get("facility_id") == "TBA" else _clean(m.get("facility_id")),
        "instructor": _clean(m.get("instructor")),
        "start_date": _iso_date(m.get("start_dt")),
        "end_date": _iso_date(m.get("end_dt")),
    }


def _section_attributes(s: dict) -> list[dict]:
    out = []
    for pair in filter(None, (s.get("crse_attr_value") or "").split(",")):
        attr, _, value = pair.partition("-")
        out.append({"attribute": attr, "value": value})
    return out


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
        "status": s.get("enrl_stat_descr"),
        "capacity": s.get("class_capacity"),
        "enrolled": s.get("enrollment_total"),
        "seats_available": s.get("enrollment_available"),
        "waitlist_capacity": s.get("wait_cap"),
        "waitlist_total": s.get("wait_tot"),
        "instructors": [i["name"] for i in s.get("instructors", []) if i.get("name")],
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
