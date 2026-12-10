"""Schedule conflicts and conflict-free course sets, computed from meeting times (AD-8).

Callers pass sections in; nothing here reads the database, so every rule can be tested from made-up
sections with no live DB and no API key.
"""
from dataclasses import dataclass

DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


@dataclass(frozen=True)
class Meeting:
    """One weekly meeting: the days it falls on and its time, in minutes after midnight."""
    days: frozenset[str]
    start: int
    end: int


@dataclass(frozen=True)
class Section:
    code: str
    section: str
    meetings: tuple[Meeting, ...]

    @property
    def label(self):
        return f"{self.code} {self.section}"


@dataclass(frozen=True)
class Conflict:
    """Two sections that meet at once: on which days, and the earliest to latest overlapping minute."""
    first: Section
    second: Section
    days: tuple[str, ...]
    start: int
    end: int


def _overlap(a: Meeting, b: Meeting):
    days = a.days & b.days
    start, end = max(a.start, b.start), min(a.end, b.end)
    # Back to back (one ends as the other starts) isn't a clash.
    if not days or start >= end:
        return None
    return days, start, end


def conflict_between(first: Section, second: Section) -> Conflict | None:
    """The clash between two sections, if any, across all their meetings."""
    days, start, end = set(), None, None
    for a in first.meetings:
        for b in second.meetings:
            found = _overlap(a, b)
            if found:
                days |= found[0]
                start = found[1] if start is None else min(start, found[1])
                end = found[2] if end is None else max(end, found[2])
    if not days:
        return None
    return Conflict(first, second, tuple(day for day in DAYS if day in days), start, end)


def find_conflicts(sections: list[Section]) -> list[Conflict]:
    """Every pair of sections that meet at the same time, in the order given.

    Two sections of the same course are alternatives, not a schedule, so they're never compared.
    """
    conflicts = []
    for index, first in enumerate(sections):
        for second in sections[index + 1:]:
            if first.code == second.code:
                continue
            conflict = conflict_between(first, second)
            if conflict:
                conflicts.append(conflict)
    return conflicts


def conflict_free_sets(courses: list[list[Section]], size: int, limit: int = 3) -> list[tuple[Section, ...]]:
    """Sets of `size` courses, one section each, no two of which clash (course-set construction).

    `courses` lists each course's sections, in the order the student prefers courses and sections;
    sets come back in that order too, so the first set favors earlier courses and sections. At most
    `limit` sets are returned.
    """
    found: list[tuple[Section, ...]] = []

    def extend(start: int, chosen: list[Section]):
        if len(found) >= limit:
            return
        if len(chosen) == size:
            found.append(tuple(chosen))
            return
        for index in range(start, len(courses)):
            # Not enough courses left to fill the set.
            if len(courses) - index < size - len(chosen):
                return
            for section in courses[index]:
                if all(conflict_between(section, other) is None for other in chosen):
                    extend(index + 1, chosen + [section])
                    if len(found) >= limit:
                        return

    if size > 0:
        extend(0, [])
    return found
