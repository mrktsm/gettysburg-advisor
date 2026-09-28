"""Tests for program requirement templates — especially that no personal progress leaks."""

from scraper.programs import clean_text, personal_keys, slug


def test_clean_text_strips_progress_prefix_and_html():
    raw = ('<p><span class=PSLONGEDITBOX><strong>Not Satisfied: &nbsp;&nbsp;</strong>'
           'CS MATH REQUIREMENT: MATH 105 and 106 or MATH 111 (2254)</span></p>')
    assert clean_text(raw) == "CS MATH REQUIREMENT: MATH 105 and 106 or MATH 111 (2254)"
    assert clean_text("<b>Satisfied:</b> History Major GPA") == "History Major GPA"
    assert clean_text("") == ""


def test_personal_keys_finds_nested_progress_fields():
    # A template must never carry the student's own progress.
    assert personal_keys({"code": "CS", "requirements": [{"text": "ok"}]}) == []
    assert personal_keys({"requirements": [{"text": "ok", "is_taken": True}]}) == ["is_taken"]
    assert set(personal_keys({"satisfied": False, "r": [{"grade": "A"}]})) == {"satisfied", "grade"}


def test_personal_keys_allows_grade_inside_requirement_text():
    # "grade" as a word in the rule is fine; only the field name is personal.
    template = {"requirements": [{"text": "Prerequisite: CS 112 with a grade of C- or better"}]}
    assert personal_keys(template) == []


def test_slug():
    assert slug("Computer Science - BA", "CS") == "computer-science-ba-cs"
    assert slug("Health Sciences-M", "HS-M") == "health-sciences-m-hs-m"
