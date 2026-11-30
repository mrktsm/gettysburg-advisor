"""Course list cards: database facts shaped for the client's course list.

Everything on a card comes from the database except the advisor's judgment:
`reason`, a line on why the course was picked, and `tag`, what it counts toward
for this student. "Gen ed" is only accepted for courses with a Gettysburg
Curriculum tag, so that label is always backed by the catalog.
"""
import re

from server.db import connect_readonly
from server.services.course_lookup import get_course_details
from server.services.term_lookup import get_term_matches
from server.stores.catalog_store import list_terms

MAX_CARDS = 8
TAGS = ("Major", "Minor", "Gen ed", "Elective")
DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
NO_PREREQUISITES = "No prerequisite information is listed. Confirm requirements with the department."


def _clock(value):
    """'13:10' -> ('1:10', 'PM')."""
    hours, minutes = (int(part) for part in value.split(":"))
    return f"{hours % 12 or 12}:{minutes:02d}", "PM" if hours >= 12 else "AM"


def _time_range(start, end):
    """'13:10'-'14:25' -> '1:10–2:25 PM'; the start keeps its suffix only when it differs."""
    (start_time, start_suffix), (end_time, end_suffix) = _clock(start), _clock(end)
    start_part = start_time if start_suffix == end_suffix else f"{start_time} {start_suffix}"
    return f"{start_part}–{end_time} {end_suffix}"


def _schedule(meetings):
    """Meetings as 'Mon / Wed · 2:35–3:25 PM; Fri · 2:10–3:00 PM', the client's schedule format."""
    timed = [m for m in meetings if not m["tba"] and m["days"] and m["start_time"] and m["end_time"]]
    timed.sort(key=lambda m: DAY_ORDER.index(m["days"][0]) if m["days"][0] in DAY_ORDER else len(DAY_ORDER))
    parts = [f"{' / '.join(m['days'])} · {_time_range(m['start_time'], m['end_time'])}" for m in timed]
    return "; ".join(parts) or "Time to be announced"


def _clean_requirement(text):
    """'Prerequisite: Prerequisites: Econ 103' -> 'Econ 103'; the card already labels it."""
    return re.sub(r"^\s*((pre|co)requisites?\s*:\s*)+", "", text, flags=re.IGNORECASE).strip()


def _requirements(prerequisites):
    """Split enforced rules into what must come first and other enrollment limits.

    PeopleSoft's enforced text is authoritative but can be a credit exclusion or
    a restriction rather than a prerequisite, so it only stands in for the
    prerequisite when its type says so; the catalog text is the fallback.
    """
    enforced, kind = prerequisites.get("enforced_text"), prerequisites.get("enforced_type")
    catalog = prerequisites.get("catalog_prerequisite_text")
    # Untyped enforced text never occurs in the scraped data; treat it as a prerequisite.
    if enforced and kind in (None, "prerequisite"):
        required = _clean_requirement(enforced)
    elif catalog and catalog.strip().rstrip(".").lower() == "none":
        required = "None listed in the catalog."
    elif catalog:
        required = _clean_requirement(catalog)
    else:
        required = NO_PREREQUISITES
    restriction = _clean_requirement(enforced) if enforced and kind not in (None, "prerequisite") else None
    return required, restriction


def _summary(description):
    if not description:
        return ""
    first = description.split(". ")[0].strip()
    return first if first.endswith(".") else first + "."


def _curriculum(course_id, code, db_path):
    connection = connect_readonly(db_path)
    try:
        return [row["value_descr"].removeprefix("MI-") for row in connection.execute(
            "SELECT v.value_descr FROM course_attributes a JOIN attribute_values v "
            "ON v.attribute = a.attribute AND v.value = a.value "
            "WHERE a.course_id = ? AND a.code = ? AND a.attribute = 'GBC' ORDER BY v.value",
            (course_id, code)) if row["value_descr"]]
    finally:
        connection.close()


def _section(section, labs):
    meetings = section["meetings"]
    notes = []
    if section.get("class_notes"):
        # Registrar notes arrive with stray line breaks and double spaces.
        note = " ".join(section["class_notes"].split())
        notes.append(note if note.endswith((".", "!", "?")) else note + ".")
    if labs:
        notes.append("A lab section is also required. Pick one when registering.")
    capacity = section["capacity"] or 0
    return {
        "name": section["section"],
        "instructor": ", ".join(section["instructors"]) or "To be announced",
        "schedule": _schedule(meetings),
        "location": next((m["location"] for m in meetings if m.get("location")), "To be announced"),
        "seats": max(section["seats_available"] or 0, 0),
        "capacity": capacity,
        **({"notes": " ".join(notes)} if notes else {}),
    }


def _term_name(term):
    return " ".join(term["term_name"].replace(",", " ").split())


def _card_id(course, term_name):
    return f"{course['course_id']}-{course['code']}-{term_name}"


def _card(match, term_name, pick, curriculum):
    course = match["course"]
    required, restriction = _requirements(match["prerequisites"] or {})
    active = [s for s in match["sections"] if s.get("class_status") != "Cancelled"]
    # Students register for the enrollment section; a 0-credit lab rides along with it.
    enrollable = [s for s in active if s.get("enrollment_section") != 0]
    labs = len(enrollable) < len(active)
    # Open sections first, so the row's schedule and seats describe one a student can get.
    enrollable.sort(key=lambda s: ((s["seats_available"] or 0) <= 0, s["section"]))
    return {
        "id": _card_id(course, term_name),
        "code": course["code"],
        "title": course["title"],
        "term": term_name,
        "credits": course["credits_min"] if course["credits_min"] is not None else 1,
        **({"tag": pick["tag"]} if pick.get("tag") else {}),
        # `eligible` is the advisor's own judgment (same as `tag`/`reason`), not a database fact —
        # defaults true for a plan-context card (`build_plan_additions`), where no add control is
        # shown and eligibility is moot.
        "eligible": pick.get("eligible", True),
        **({"ineligible_reason": pick["ineligible_reason"]}
           if not pick.get("eligible", True) and pick.get("ineligible_reason") else {}),
        "curriculum": curriculum,
        "summary": _summary(course["description"]),
        "reason": pick["reason"].strip(),
        "description": course["description"] or "No catalog description is listed.",
        "prerequisites": required,
        **({"restrictions": restriction} if restriction else {}),
        "sections": [_section(s, labs) for s in enrollable],
    }


def build_course_cards(term, picks, *, db_path, require_offered=True):
    """Return cards for [{code, reason, tag?}] in a term, in the order given.

    Codes with no listing are always reported in `missing` rather than shown. Whether "no
    sections that term" is treated the same way depends on `require_offered`: true (the
    default, for show_courses/add_to_plan, where a card with nothing to schedule makes no
    sense) reports it in `missing` too; false (show_course_card's own direct-lookup case,
    FR-46 — a factual question about a named course deserves an answer even when it isn't
    offered this term) builds the card anyway, with an empty `sections` list that the client
    already renders as "Sections not yet listed" (the same fallback a card with unscheduled
    sections already uses). A "Gen ed" tag on a course with no curriculum tag is dropped and
    reported in `untagged`. Status is ok, no_cards, or term_not_found. Invalid inputs raise
    ValueError; database errors raise sqlite3.Error.
    """
    if not picks or len(picks) > MAX_CARDS:
        raise ValueError(f"Choose between 1 and {MAX_CARDS} courses")
    if any(pick.get("tag") not in (None, *TAGS) for pick in picks):
        raise ValueError(f"tag must be one of {', '.join(TAGS)}")
    cards, missing, untagged, term_name = [], [], [], None
    for pick in picks:
        result = get_course_details(pick["code"], term, db_path=db_path)
        if result["status"] == "term_not_found":
            return {"status": "term_not_found", "term": term, "cards": [], "missing": [], "untagged": []}
        # "Fall, 2026" reads as "Fall 2026" on a card.
        term_name = _term_name(result["term"])
        if not result["matches"]:
            missing.append(result["code"])
            continue
        offered = result["matches"] if require_offered is False else [
            match for match in result["matches"] if match["sections"]]
        if not offered:
            missing.append(result["code"])
        for match in offered:
            course = match["course"]
            # A code can name several listings (MATH 112 and its honors section), and
            # the model may pick the same code twice; each listing gets one card.
            if any(card["id"] == _card_id(course, term_name) for card in cards):
                continue
            curriculum = _curriculum(course["course_id"], course["code"], db_path)
            if pick.get("tag") == "Gen ed" and not curriculum:
                untagged.append(course["code"])
                pick = {**pick, "tag": None}
            cards.append(_card(match, term_name, pick, curriculum))
    return {"status": "ok" if cards else "no_cards", "term": term, "cards": cards,
            "missing": missing, "untagged": untagged}


def build_plan_additions(term, picks, *, db_path):
    """Cards for courses the student asked to add to their plan, in the order given.

    Same facts as `build_course_cards`, but the advisor's reason is optional here: the student
    already chose these, so a card without one falls back to its catalog summary on the client.
    Picks are [{code, reason?, tag?}]; the status, `missing`, and `untagged` mean what they do there.
    """
    result = build_course_cards(
        term,
        [{**pick, "reason": (pick.get("reason") or "").strip()} for pick in picks],
        db_path=db_path,
    )
    given = {" ".join(pick["code"].upper().split()): (pick.get("reason") or "").strip() for pick in picks}
    for card in result["cards"]:
        # Only a reason the advisor actually wrote is kept.
        if not given.get(card["code"]):
            card.pop("reason", None)
    return result


def build_plan_removals(term, codes, *, db_path):
    """Resolve course codes to remove from the client's plan, for the remove_from_plan tool.

    The plan itself lives only in the client (never persisted server-side, AD-1/NFR-3), so this
    does not touch the plan directly — it resolves each code the same way build_course_cards does
    (same missing/term_not_found handling), without building full card detail nothing here needs
    (schedule, sections, description). `codes` is 1 to MAX_CARDS plain course codes. A code
    matching more than one distinct listing (e.g. MATH 112 regular vs Honors) resolves to every
    one of them — the client already only removes whichever of those its own plan actually has.
    """
    if not codes or len(codes) > MAX_CARDS:
        raise ValueError(f"Choose between 1 and {MAX_CARDS} courses")
    removed, missing, seen = [], [], set()
    for code in codes:
        result = get_course_details(code, term, db_path=db_path)
        if result["status"] == "term_not_found":
            return {"status": "term_not_found", "term": term, "removed": [], "missing": []}
        offered = [match for match in result["matches"] if match["sections"]]
        if not offered:
            missing.append(result["code"])
            continue
        for match in offered:
            course = match["course"]
            entry_id = _card_id(course, _term_name(result["term"]))
            if entry_id in seen:
                continue
            seen.add(entry_id)
            removed.append({"id": entry_id, "code": course["code"]})
    return {"status": "ok" if removed else "no_cards", "term": term, "removed": removed, "missing": missing}


def lookup_course_cards(code, term=None, *, db_path):
    """Details opened from prose, including catalog courses without sections.

    An explicit semester must resolve uniquely. Without one, use the newest
    stored term; its name remains visible on the card.
    """
    if term:
        resolved = get_term_matches(term, db_path=db_path)
        if resolved["status"] != "ok":
            return {"status": resolved["status"], "cards": []}
        selected = resolved["matches"][0]
    else:
        terms = list_terms(db_path)
        if not terms:
            return {"status": "term_not_found", "cards": []}
        selected = terms[-1]
    result = get_course_details(code, selected["term"], db_path=db_path)
    name = _term_name(selected)
    cards = []
    for match in result["matches"]:
        course = match["course"]
        if course.get("administrative"):
            continue
        card = _card(match, name, {"reason": ""},
                     _curriculum(course["course_id"], course["code"], db_path))
        card.pop("reason", None)
        cards.append(card)
    return {"status": "ok" if cards else "course_not_found", "cards": cards}
