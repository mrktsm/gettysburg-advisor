"""Request-local planner state. Only streamed revisions change the browser's plan."""
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, StrictStr, model_validator

from server.services.course_cards import build_course_cards

MAX_PLAN_ENTRIES = 80
Slot = Literal["week", "alternative"]


class Section(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: StrictStr = Field(min_length=1, max_length=80)
    instructor: StrictStr = Field(max_length=1000)
    schedule: StrictStr = Field(max_length=2000)
    location: StrictStr = Field(max_length=1000)
    seats: StrictInt = Field(ge=0)
    capacity: StrictInt = Field(ge=0)
    notes: StrictStr | None = Field(default=None, max_length=16000)


class PlanCourse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: StrictStr = Field(min_length=1, max_length=200)
    code: StrictStr = Field(min_length=1, max_length=40)
    title: StrictStr = Field(min_length=1, max_length=500)
    term: StrictStr = Field(min_length=1, max_length=80)
    credits: float = Field(ge=0, le=100, allow_inf_nan=False)
    tag: Literal["Major", "Minor", "Gen ed", "Elective"] | None = None
    curriculum: list[StrictStr] | None = Field(default=None, max_length=40)
    summary: StrictStr = Field(max_length=16000)
    reason: StrictStr | None = Field(default=None, max_length=16000)
    eligible: StrictBool = True
    ineligible_reason: StrictStr | None = Field(default=None, max_length=16000)
    description: StrictStr = Field(max_length=32000)
    prerequisites: StrictStr = Field(max_length=16000)
    restrictions: StrictStr | None = Field(default=None, max_length=16000)
    sections: list[Section] = Field(max_length=100)


class PlanEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    course: PlanCourse
    section: StrictStr = Field(max_length=80)
    slot: Slot

    @model_validator(mode="after")
    def section_belongs_to_course(self):
        if self.course.sections and self.section not in {s.name for s in self.course.sections}:
            raise ValueError("Section must belong to the planned course")
        if not self.course.sections and self.section:
            raise ValueError("A course without sections cannot select a section")
        return self


class PlannerState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: StrictInt = Field(ge=0)
    entries: list[PlanEntry] = Field(max_length=MAX_PLAN_ENTRIES)
    term: StrictStr | None = Field(default=None, max_length=80)
    open: StrictBool = False

    @model_validator(mode="after")
    def unique_courses(self):
        ids = [entry.course.id for entry in self.entries]
        if len(ids) != len(set(ids)):
            raise ValueError("Planner course IDs must be unique across terms")
        return self


def _meetings(schedule):
    """The same registrar schedule format used by the browser's conflict checks."""
    def minutes(clock, suffix):
        hour, _, minute = clock.partition(":")
        return (int(hour) % 12 + (12 if suffix.upper() == "PM" else 0)) * 60 + int(minute or 0)

    for part in schedule.split(";"):
        days, separator, time = part.partition("·")
        if not separator:
            continue
        match = re.fullmatch(r"\s*(\d{1,2}(?::\d{2})?)\s*(AM|PM)?\s*[–-]\s*(\d{1,2}(?::\d{2})?)\s*(AM|PM)\s*", time, re.I)
        if not match:
            continue
        start_clock, start_suffix, end_clock, end_suffix = match.groups()
        start, end = minutes(start_clock, start_suffix or end_suffix), minutes(end_clock, end_suffix)
        if not start_suffix and start > end:
            start -= 720
        yield {day for day in ("Mon", "Tue", "Wed", "Thu", "Fri") if day in days}, start, end


def _conflicts(entry, others):
    section = next((s for s in entry.course.sections if s.name == entry.section), None)
    meetings = list(_meetings(section.schedule)) if section else []
    clashes = []
    for other in others:
        if other.course.id == entry.course.id or other.course.term != entry.course.term or other.slot != "week":
            continue
        theirs = next((s for s in other.course.sections if s.name == other.section), None)
        if theirs and any(days & other_days and start < other_end and other_start < end
                          for days, start, end in meetings for other_days, other_start, other_end in _meetings(theirs.schedule)):
            clashes.append(other.course.id)
    return clashes


class PlannerSession:
    def __init__(self, state):
        self.state = state.model_copy(deep=True)

    def view(self):
        return {"status": "ok", "revision": self.state.revision, "selected_term": self.state.term,
                "open": self.state.open, "entries": [
                    {"course_id": e.course.id, "code": e.course.code, "title": e.course.title,
                     "term": e.course.term, "credits": e.course.credits, "section": e.section, "slot": e.slot,
                     "sections": [s.model_dump(exclude_none=True) for s in e.course.sections],
                     "conflicts_with": _conflicts(e, self.state.entries) if e.slot == "week" else []}
                    for e in self.state.entries]}

    def commit(self, message, *, focus_id=None, announce=True):
        before = self.state.revision
        self.state.revision += 1
        return {"status": "ok", "message": message, "revision": self.state.revision,
                "_display": {"type": "planner", "baseRevision": before,
                             "planner": {**self.state.model_dump(exclude_none=True), "term": self.state.term}, "message": message, "announce": announce,
                             **({"focusId": focus_id} if focus_id else {})}}

    def find(self, course_id):
        return next((e for e in self.state.entries if e.course.id == course_id), None)

    def add(self, args, db_path):
        if len(self.state.entries) >= MAX_PLAN_ENTRIES:
            return {"status": "plan_full", "message": "Remove a course before adding another."}
        result = build_course_cards(args.term, [{"code": args.code, "reason": "Added at your request."}], db_path=db_path)
        cards = result["cards"]
        if not cards:
            return {"status": "course_not_found", "message": "No matching enrollable course was found in that term."}
        if args.course_id:
            cards = [card for card in cards if card["id"] in {
                args.course_id, f"{args.course_id}-{card['code']}-{card['term']}",
            }]
            if not cards:
                return {"status": "listing_not_found",
                        "message": "This ID did not match an offered listing. Use a catalog course_id from lookup_course or omit it to resolve by code and term."}
        if len(cards) > 1:
            return {"status": "ambiguous", "message": "Ask the student which listing they mean.",
                    "matches": [{k: card[k] for k in ("id", "code", "title", "term")} for card in cards]}
        course = PlanCourse.model_validate(cards[0])
        if self.find(course.id):
            return {"status": "unchanged", "message": f"{course.code} is already in the plan; use move_in_plan or choose_plan_section."}
        if not course.sections:
            return {"status": "no_sections", "message": "No enrollable sections are listed for this course."}
        if args.section and args.section not in {s.name for s in course.sections}:
            return {"status": "section_not_found", "sections": [s.name for s in course.sections]}
        week = [e for e in self.state.entries if e.course.term == course.term and e.slot == "week"]
        slot = args.slot or ("week" if len(week) < 4 else "alternative")
        entry = PlanEntry(course=course, section=args.section or course.sections[0].name, slot=slot)
        if not args.section:
            entry.section = next((s.name for s in course.sections
                                  if not _conflicts(entry.model_copy(update={"section": s.name}), week)), entry.section)
        self.state.entries.append(entry)
        self.state.term, self.state.open = course.term, True
        place = "your week" if slot == "week" else "alternatives"
        response = self.commit(f"{course.code} added to {place} · {course.term} · Section {entry.section}.")
        response["conflicts_with"] = _conflicts(entry, week) if slot == "week" else []
        return response

    def run(self, name, args, db_path):
        if name == "get_plan":
            return self.view()
        if name == "add_to_plan":
            return self.add(args, db_path)
        if name == "hide_plan":
            self.state.open = False
            return self.commit("Planner closed.", announce=False)
        if name == "show_plan":
            terms = list(dict.fromkeys(e.course.term for e in self.state.entries))
            if args.term and args.term not in terms:
                return {"status": "term_not_in_plan", "terms": terms}
            self.state.term = args.term or self.state.term or (terms[-1] if terms else None)
            self.state.open = True
            return self.commit(f"Showing your plan{f' · {self.state.term}' if self.state.term else ''}.", announce=False)
        entry = self.find(args.course_id)
        if not entry:
            return {"status": "course_not_in_plan", "message": "Read get_plan and use an exact course_id from it."}
        label = f"{entry.course.code} · {entry.course.term}"
        if name == "move_in_plan":
            if entry.slot == args.slot:
                return {"status": "unchanged", "message": f"{label} is already in {args.slot}."}
            self.state.term, self.state.open = entry.course.term, True
            self.state.entries.remove(entry)
            entry.slot = args.slot
            self.state.entries.append(entry)
            place = "your week" if args.slot == "week" else "alternatives"
            result = self.commit(f"{label} moved to {place}.")
            result["conflicts_with"] = _conflicts(entry, self.state.entries) if args.slot == "week" else []
            return result
        if name == "remove_from_plan":
            self.state.term, self.state.open = entry.course.term, True
            self.state.entries.remove(entry)
            if not any(e.course.term == self.state.term for e in self.state.entries):
                self.state.term = self.state.entries[-1].course.term if self.state.entries else None
            return self.commit(f"{label} removed from your plan.")
        if name == "choose_plan_section":
            if args.section not in {s.name for s in entry.course.sections}:
                return {"status": "section_not_found", "sections": [s.name for s in entry.course.sections]}
            if entry.section == args.section:
                return {"status": "unchanged", "message": f"{label} already uses section {args.section}."}
            self.state.term, self.state.open = entry.course.term, True
            entry.section = args.section
            result = self.commit(f"{label} changed to section {entry.section}.")
            result["conflicts_with"] = _conflicts(entry, self.state.entries) if entry.slot == "week" else []
            return result
        if name == "show_plan_course":
            self.state.term, self.state.open = entry.course.term, True
            return self.commit(f"Showing details for {label}.", focus_id=entry.course.id, announce=False)
        raise ValueError("Unsupported planner tool")
