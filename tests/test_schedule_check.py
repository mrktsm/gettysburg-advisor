"""check_schedule against the real catalog: the service and the tool the model calls."""
from server.llm.tools import execute_tool
from server.services.schedule_check import check_schedule

DB = "database/course_advising.db"
SPRING = "2272"


def test_finds_the_spring_clash_between_cs_221_and_psych_101_d():
    result = check_schedule(SPRING, [{"code": "CS 221", "section": "A"}, {"code": "PSYCH 101", "section": "D"}], db_path=DB)
    assert result["fits"] is False
    assert result["conflicts"] == [{"sections": ["CS 221 A", "PSYCH 101 D"], "days": ["Mon", "Wed"], "overlap": "2:35 PM–3:25 PM"}]


def test_sections_that_fit_say_so():
    result = check_schedule(SPRING, [{"code": "CS 221", "section": "A"}, {"code": "MATH 212", "section": "A"}, {"code": "PSYCH 101", "section": "A"}], db_path=DB)
    assert result["fits"] is True and result["conflicts"] == []
    assert result["checked"] == ["CS 221 A", "MATH 212 A", "PSYCH 101 A"]


def test_reports_a_section_the_term_does_not_have_instead_of_guessing():
    result = check_schedule(SPRING, [{"code": "cs 221", "section": "a"}, {"code": "CS 999", "section": "A"}], db_path=DB)
    assert result["not_found"] == ["CS 999 A"]
    assert result["checked"] == ["CS 221 A"]


def test_tool_validates_its_arguments():
    assert execute_tool("check_schedule", {"term": SPRING, "sections": [{"code": "CS 221", "section": "A"}]}, db_path=DB)["status"] == "invalid_arguments"
    result = execute_tool("check_schedule", {"term": SPRING, "sections": [{"code": "CS 221", "section": "A"}, {"code": "PSYCH 101", "section": "D"}]}, db_path=DB)
    assert result["fits"] is False
