"""Regression tests for parsing quirks found in real Gettysburg PeopleSoft data."""

import pytest

from scraper.normalize import (Catalog, CourseCodeExtractor, _clean, _components, _location, _meeting, classify_enforced,
                               extract_catalog_prereq_text)

SUBJECTS = {
    "ANTH": "Anthropology", "ARTS": "Art Studio", "AS": "Asian Studies", "CHEM": "Chemistry", "CS": "Computer Science",
    "DS": "Data Science", "ECON": "Economics", "FREN": "French", "GER": "German Studies",
    "MATH": "Mathematics", "MGT": "Management", "MUS_CLAS": "Music: Classes", "PHY": "Physics",
    "POL": "Political Science",
}


@pytest.fixture
def x():
    return CourseCodeExtractor(SUBJECTS)


@pytest.mark.parametrize("text, codes", [
    ("Prerequisite: CS 111 with a C- or better", ["CS 111"]),
    ("Computer Science 111 or 112", ["CS 111", "CS 112"]),                  # number binds to last subject
    ("Computer Science 107/111 and Mathematics 111", ["CS 107", "CS 111", "MATH 111"]),
    ("ARTS141, 251, or permission of instructor", ["ARTS 141", "ARTS 251"]),  # no space (ARTS 252)
    ("ECON/MGT 267", ["ECON 267", "MGT 267"]),                              # slash-joined subjects (ECON 371)
    ("CS 216 and Math 215", ["CS 216", "MATH 215"]),                       # code in title case
    ("two 300-level computer science courses", []),                        # "300-level" isn't a course (CS 440)
    ("CS 216 as well as DS 256", ["CS 216", "DS 256"]),                    # "as" is not subject AS
    ("none", []),
    ("CHEM 108, PHYS 110, and MATH 112", ["CHEM 108", "PHY 110", "MATH 112"]),  # PHYS alias, not CHEM 110 (CHEM 306)
    ("XYZ 101 or CS 111", ["XYZ 101", "CS 111"]),                           # unknown caps code starts a subject
    ("(Econ 101, one course from 201-239 and Math 111 or 106)", ["ECON 101", "MATH 111", "MATH 106"]),  # range skipped
    ("German 202, 204-GC or Ger 301 or placement", ["GER 202", "GER 204-GC", "GER 301"]),  # GER 305
    ("CHEM 107-I or MATH 112-BM", ["CHEM 107-I", "MATH 112-BM"]),                          # suffixed catalog numbers
    ("Calculus 111 (can be taken concurrently)", ["MATH 111"]),                         # PHY 109
    ("a GPA of 3.000 and CS 216", ["CS 216"]),
    ("MUS_CLAS 120, 121, 149", ["MUS_CLAS 120", "MUS_CLAS 121", "MUS_CLAS 149"]),
    ("Math 211 AND 225 with grade of C-", ["MATH 211", "MATH 225"]),                    # MATH 325: AND isn't a subject
    ("MUS-CLAS 205, MUS-CLAS 242", ["MUS_CLAS 205", "MUS_CLAS 242"]),                  # MUS_CLAS 305: hyphen variant
    ("One course in Economics at the 200 or 300-level", []),                           # AS 340: both are levels
    ("Two 200 or 300 level education courses", []),                                    # EDUC 380
    ("ANTH 103 or 106 and 1 200 Anthropolgy course", ["ANTH 103", "ANTH 106"]),        # ANTH 325: a level
])
def test_course_codes(x, text, codes):
    assert x.extract(text) == codes


@pytest.mark.parametrize("text, default, codes", [
    ("Completion of one from the following: 101,102,103,104", "POL", ["POL 101", "POL 102", "POL 103", "POL 104"]),
    ("have completed 101-102", "FREN", ["FREN 101", "FREN 102"]),             # a sequence, not a range
    ("Italian 102 or placement", "ITAL", ["ITAL 102"]),
])
def test_default_subject(x, text, default, codes):
    assert x.extract(text, default_subject=default) == codes


def test_unbound_numbers(x):
    assert x.scan("111 or permission of instructor") == ([], ["111"])


@pytest.mark.parametrize("text, kind", [
    ("Prerequisite: CS 111 with a C- or better", "prerequisite"),
    ("Pre-Req: Pol 101 and 224.", "prerequisite"),                                  # POL 301
    ("MUS_CLAS 205", "prerequisite"),                                               # unlabelled (MUS_CLAS 410)
    ("Corequisite: MATH 111", "corequisite"),                                       # MATH 110
    ("Students that have received credit for CS 111 may not receive credit for CS 103 or CS 107.", "credit_exclusion"),
    ("Sophomores, Juniors or Seniors", "restriction"),
    ("SPAN 101 Placement", "restriction"),                                          # only names itself
])
def test_classify_enforced(x, text, kind):
    own = "SPAN 101" if text.startswith("SPAN") else "CS 107"
    assert classify_enforced(text, own, x)[0] == kind


@pytest.mark.parametrize("text, body", [
    ("ES 263 pre-req is ES 230", "ES 230"),                                             # ES 363
    ("EDUC 260/360 Pre-Req EDUC 199 or MUS_CLAS 149", "EDUC 199 or MUS_CLAS 149"),       # EDUC 260
    ("Pre-Req for PHY/CHEM 358: CHEM 108 and either PHY 110 or PHY 111", "CHEM 108 and either PHY 110 or PHY 111"),
    ("Econ 301 pre-requisite: Econ 241 and 245", "Econ 241 and 245"),
    ("MGT 111 and MGT 270 Prerequisite", "MGT 111 and MGT 270 "),                        # trailing label (MGT 367)
])
def test_enforced_prereq_body(x, text, body):
    assert classify_enforced(text, "XX 999", x) == ("prerequisite", body)


def test_catalog_resolve():
    cat = Catalog({"MUS_CLAS": ["142"], "CS": ["111", "450-475"]})
    assert cat.resolve("CS 111") == "CS 111"
    assert cat.resolve("CS 460") == "CS 460"          # inside a catalog range
    assert cat.resolve("MUSIC 142") == "MUS_CLAS 142"  # split subject family (MUS_CLAS 241)
    assert cat.resolve("ECON 101") is None             # retired course
    assert cat.resolve("CS 111-X") == "CS 111"         # suffix falls back to the plain number
    assert Catalog({"HS": ["210"]}).resolve("HES 210") == "HS 210"  # renamed subject (HS 309)
    assert Catalog({"WGS": ["120"]}).resolve("WS 120") == "WGS 120"  # renamed subject (WGS 300)
    assert Catalog({"ARTS": ["251"]}).resolve("VAS 251") == "ARTS 251"  # renamed subject (ARTS 351)


@pytest.mark.parametrize("description, prereq, coreq", [
    ("Second course. Prerequisite: Computer Science 111.", "Computer Science 111", None),
    ("Intro. Prerequisite: none.", "none", None),
    ("Methods. No prerequisites.", "none", None),                                          # ANTH 103
    ("Assets. Prerequisite- ECON/MGT 267.\nECON 371 and MGT 371 are cross-listed.", "ECON/MGT 267", None),
    ("Blah. Prerequisite(s): CS 216 and Math 215. Corequisite: CS 217. Offered fall.", "CS 216 and Math 215", "CS 217"),
    ("Blah. Math 111 can be taken concurrently as a co-requisite.", None,
     "Math 111 can be taken concurrently as a co-requisite"),                               # ECON 241
    ("Prerequisite for other certification coursework.", None, None),                      # EDUC 201: not a prereq
    ("Intro. Pre-Req: Pol 101 and 224.", "Pol 101 and 224", None),
    ("Tools. Prerequisite: PP 221 PP 251 and PHP 251 are cross-listed.", "PP 221", None),     # PP 251: missing period
    ("Tools. Prerequisite: ARTS 251\nIntro to Painting class", "ARTS 251", None),              # ends at line break
])
def test_catalog_prereq_text(description, prereq, coreq):
    out = extract_catalog_prereq_text(description)
    assert (out["prerequisite_text"], out["corequisite_text"]) == (prereq, coreq)


def test_catalog_exclusion_text():
    out = extract_catalog_prereq_text("Intro. Students that have received credit for ECON 103 cannot receive credit for ECON 105.")
    assert out["exclusion_text"] == "Students that have received credit for ECON 103 cannot receive credit for ECON 105"


@pytest.mark.parametrize("facility, room, expected", [
    ("Glatfelter Hall 201 Computer L", "201", "Glatfelter Hall 201"),
    ("Glatfelter Hall 112(lLinuxOper", "112", "Glatfelter Hall 112"),
    ("West 110", "110", "West 110"),
    ("TBA", None, None),
])
def test_location(facility, room, expected):
    assert _location(facility, room) == expected


def test_meeting_times_and_tba():
    m = _meeting({"days": "MoWeFr", "start_time": "13.10.00.000000", "end_time": "14.00.00.000000",
                  "start_dt": "08/24/2026", "end_dt": "12/04/2026"})
    assert (m["days"], m["start_time"], m["end_time"], m["tba"]) == (["Mon", "Wed", "Fri"], "13:10", "14:00", False)
    tba = _meeting({"days": "TBA", "start_time": "00.00.00.000000", "end_time": "00.00.00.000000",
                    "facility_id": "TBA", "facility_descr": "TBA", "instructor": "To Be Announced"})
    assert (tba["days"], tba["tba"], tba["start_time"], tba["location"], tba["facility_id"], tba["instructor"]) == \
        ([], True, None, None, None, None)
    days_only = _meeting({"days": "TuTh", "start_time": "", "end_time": "", "facility_descr": "TBA"})  # ECON 420
    assert (days_only["days"], days_only["tba"], days_only["start_time"]) == (["Tue", "Thu"], True, None)


def test_small_helpers():
    assert _clean(".") is None                      # placeholder class notes
    assert _components('<table class="PSTEXT"><tr><td>Laboratory Required, Lecture Required</td></tr></table>') == \
        ["Laboratory Required", "Lecture Required"]


def test_recommended_is_not_required(x):
    from scraper.normalize import normalize_course
    details = {"course_title": "Advanced Micro", "descrlong": "Theory. Prerequisite: ECON 241 and ECON 245.",
               "offerings": [{"subject": "ECON", "catalog_nbr": " 302", "crse_offer_nbr": 1,
                              "req_group": "Prerequisites: ECON 241 and ECON 245. ECON 350 recommended."}]}
    p = normalize_course("000001", details, "ECON", "302", x)["prerequisites"]  # ECON 302
    assert p["prerequisite_course_codes"] == ["ECON 241", "ECON 245"]
    assert p["recommended_course_codes"] == ["ECON 350"]
