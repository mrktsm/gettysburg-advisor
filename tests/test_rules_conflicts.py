"""The schedule rules, from made-up sections: no database and no model (AD-8)."""
from server.rules.conflicts import Meeting, Section, conflict_between, conflict_free_sets, find_conflicts


def at(days, start, end):
    """A meeting on days like "MW" or "TTh", between times like "2:35" and "3:25" (24-hour)."""
    names = {"M": "Mon", "T": "Tue", "W": "Wed", "Th": "Thu", "F": "Fri"}
    parts, index = [], 0
    while index < len(days):
        token = days[index:index + 2] if days[index:index + 2] == "Th" else days[index]
        parts.append(names[token])
        index += len(token)
    clock = lambda text: int(text.split(":")[0]) * 60 + int(text.split(":")[1])
    return Meeting(frozenset(parts), clock(start), clock(end))


def section(code, name, *meetings):
    return Section(code, name, tuple(meetings))


CS221 = section("CS 221", "A", at("MW", "14:35", "15:25"), at("F", "14:10", "15:00"))
PSYCH_D = section("PSYCH 101", "D", at("MW", "14:35", "15:50"))
PSYCH_A = section("PSYCH 101", "A", at("TTh", "10:00", "11:15"))
MATH_A = section("MATH 212", "A", at("TTh", "11:30", "12:45"))
MATH_B = section("MATH 212", "B", at("TTh", "13:10", "14:25"))


def test_finds_the_days_and_window_two_sections_share():
    conflict = conflict_between(CS221, PSYCH_D)
    assert conflict.days == ("Mon", "Wed")
    assert (conflict.start, conflict.end) == (14 * 60 + 35, 15 * 60 + 25)


def test_back_to_back_and_different_days_are_not_clashes():
    assert conflict_between(PSYCH_A, MATH_A) is None
    assert conflict_between(section("A 1", "A", at("MW", "10:00", "10:50")), section("B 1", "A", at("MW", "10:50", "11:40"))) is None
    assert conflict_between(CS221, MATH_B) is None


def test_lists_every_clashing_pair_once_in_order():
    conflicts = find_conflicts([CS221, MATH_A, PSYCH_D])
    assert [(c.first.label, c.second.label) for c in conflicts] == [("CS 221 A", "PSYCH 101 D")]


def test_sections_of_one_course_are_not_compared():
    assert find_conflicts([PSYCH_D, section("PSYCH 101", "E", at("MW", "14:35", "15:50"))]) == []


def test_a_section_without_meeting_times_never_clashes():
    assert find_conflicts([CS221, section("IS 1", "A")]) == []


def test_builds_conflict_free_sets_in_preferred_order():
    sets = conflict_free_sets([[CS221], [PSYCH_D, PSYCH_A], [MATH_A, MATH_B]], size=3)
    labels = [[s.label for s in found] for found in sets]
    # PSYCH 101 D clashes with CS 221, so every set uses A; MATH 212 A is preferred, then B.
    assert labels == [["CS 221 A", "PSYCH 101 A", "MATH 212 A"], ["CS 221 A", "PSYCH 101 A", "MATH 212 B"]]


def test_sets_can_leave_courses_out_and_stop_at_the_limit():
    sets = conflict_free_sets([[CS221], [PSYCH_D], [MATH_A], [MATH_B]], size=2, limit=2)
    assert [[s.label for s in found] for found in sets] == [["CS 221 A", "MATH 212 A"], ["CS 221 A", "MATH 212 B"]]


def test_no_set_when_everything_clashes():
    assert conflict_free_sets([[CS221], [PSYCH_D]], size=2) == []
