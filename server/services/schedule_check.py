"""Checks sections for time clashes: loads their meetings from the catalog and asks rules/ (AD-8).

The result is the fact the model explains to the student. It never works out overlaps itself.
"""
from server.rules.conflicts import Meeting, Section, find_conflicts
from server.stores import catalog_store


def _minutes(clock):
    hours, minutes = clock.split(":")[:2]
    return int(hours) * 60 + int(minutes)


def _clock(minutes):
    hour, minute = divmod(minutes, 60)
    return f"{hour % 12 or 12}:{minute:02d} {'AM' if hour < 12 else 'PM'}"


def _normalize(code):
    return " ".join(code.upper().split())


def check_schedule(term, picks, *, db_path):
    """Whether the picked sections (`{code, section}` each) meet at the same time in a term.

    Sections the term doesn't have, and meetings without listed times, are reported rather than
    guessed at, since a section without times can't be shown to clash.
    """
    sections, not_found, without_times = [], [], []
    for pick in picks:
        code, name = _normalize(pick["code"]), pick["section"].strip().upper()
        rows = catalog_store.section_meetings(term, code, name, db_path)
        if not rows:
            not_found.append(f"{code} {name}")
            continue
        meetings = tuple(
            Meeting(frozenset((row["days"] or "").split(",")) - {""}, _minutes(row["start_time"]), _minutes(row["end_time"]))
            for row in rows if row["start_time"] and row["end_time"]
        )
        if not meetings:
            without_times.append(f"{code} {name}")
        sections.append(Section(code, name, meetings))

    conflicts = [
        {
            "sections": [conflict.first.label, conflict.second.label],
            "days": list(conflict.days),
            "overlap": f"{_clock(conflict.start)}–{_clock(conflict.end)}",
        }
        for conflict in find_conflicts(sections)
    ]
    return {
        "status": "ok",
        "term": term,
        "checked": [section.label for section in sections],
        "conflicts": conflicts,
        "fits": not conflicts,
        "not_found": not_found,
        "no_meeting_times": without_times,
    }
