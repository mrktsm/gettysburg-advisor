"""Course search and course list cards against an isolated database."""
import sqlite3
import unittest

from server.services.course_cards import build_course_cards
from server.services.course_search import search_courses
from test_course_lookup import CourseDatabaseFixture


class CourseListFixture(CourseDatabaseFixture):
    def setUp(self):
        super().setUp()
        with sqlite3.connect(self.db) as con:
            con.executescript("""
                INSERT INTO subjects VALUES ('ECON', 'Economics');
                UPDATE terms SET term_name = 'Fall, 2026' WHERE term = 'fall';
                UPDATE courses SET description = 'Lists and trees. Learn to analyze them.', credits_min = 1
                WHERE code = 'CS 1';
                INSERT INTO courses (course_id, code, subject, catalog_number, title, description, credits_min)
                VALUES ('010', 'ECON 103', 'ECON', '103', 'Microeconomics', 'Markets and firms.', 1),
                       ('011', 'ECON 241', 'ECON', '241', 'Statistics', 'Data and inference.', 1),
                       ('012', 'ECON 9', 'ECON', '9', 'Study Away', 'Placeholder.', 0);
                UPDATE courses SET administrative = 1 WHERE code = 'ECON 9';
                INSERT INTO attribute_values VALUES
                    ('GBC', 'Gettysburg Curriculum', 'GQR', 'Quantitative Reasoning'),
                    ('GBC', 'Gettysburg Curriculum', 'GSS', 'MI-Social Science');
                INSERT INTO course_attributes (course_id, code, attribute, value)
                VALUES ('010', 'ECON 103', 'GBC', 'GSS'), ('011', 'ECON 241', 'GBC', 'GQR');
                INSERT INTO course_prerequisites (course_id, code, enforced_text)
                VALUES ('011', 'ECON 241', 'ECON 103 with a C- or better');
                INSERT INTO sections (term, class_number, course_id, course_code, section,
                                      enrollment_section, capacity, seats_available, class_status, class_notes)
                VALUES ('fall', 10, '010', 'ECON 103', 'A', 1, 32, 0, 'Active', 'Seats for FY;
                         10 for others'),
                       ('fall', 11, '010', 'ECON 103', 'B', 1, 32, 2, 'Active', NULL),
                       ('fall', 12, '010', 'ECON 103', 'LA1', 0, 16, 1, 'Active', NULL),
                       ('fall', 13, '010', 'ECON 103', 'C', 1, 32, 5, 'Cancelled', NULL),
                       ('fall', 14, '011', 'ECON 241', 'A', 1, 20, 4, 'Active', NULL),
                       ('fall', 15, '012', 'ECON 9', 'A', 1, 99, 99, 'Active', NULL);
                INSERT INTO section_instructors (term, class_number, instructor_name)
                VALUES ('fall', 11, 'M. Zazworsky');
                INSERT INTO section_meetings (id, term, class_number, start_time, end_time, location)
                VALUES (10, 'fall', 11, '11:30', '12:20', 'West 114'),
                       (11, 'fall', 11, '09:00', '09:50', 'West 114');
                INSERT INTO meeting_days VALUES (10, 'Mon'), (10, 'Wed'), (11, 'Fri');
            """)


class CourseSearchTests(CourseListFixture, unittest.TestCase):
    def search(self, **filters):
        return search_courses("fall", db_path=self.db, **filters)

    def test_filters_combine(self):
        self.assertEqual([m["code"] for m in self.search(subject=" econ ")["matches"]], ["ECON 103", "ECON 241"])
        self.assertEqual([m["code"] for m in self.search(subject="ECON", level="200")["matches"]], ["ECON 241"])
        self.assertEqual([m["code"] for m in self.search(query="markets FIRMS")["matches"]], ["ECON 103"])
        for curriculum in ("GQR", "quantitative reasoning"):
            self.assertEqual([m["code"] for m in self.search(curriculum=curriculum)["matches"]], ["ECON 241"])

    def test_counts_enrollment_sections_and_cleans_tags(self):
        econ = self.search(subject="ECON")["matches"][0]
        # The lab and the cancelled lecture are not offerings a student enrolls in.
        self.assertEqual((econ["sections"], econ["open_seats"]), (2, 2))
        self.assertEqual(econ["curriculum"], ["Social Science"])

    def test_skips_placeholders_and_reports_missing(self):
        self.assertNotIn("ECON 9", [m["code"] for m in self.search(subject="ECON")["matches"]])
        self.assertEqual(self.search(subject="BIO")["status"], "no_matches")
        self.assertEqual(search_courses("absent", subject="CS", db_path=self.db)["status"], "term_not_found")

    def test_rejects_unbounded_or_invalid_searches(self):
        for filters in ({}, {"level": "250"}, {"subject": " "}, {"query": "!!"}):
            with self.subTest(filters=filters), self.assertRaises(ValueError):
                self.search(**filters)
        self.assertEqual(self.search(query="' OR 1=1 --")["status"], "no_matches")


class CourseCardTests(CourseListFixture, unittest.TestCase):
    def cards(self, *picks):
        return build_course_cards("fall", list(picks), db_path=self.db)

    def test_card_comes_from_the_database(self):
        result = self.cards({"code": "econ 103", "reason": " Fits your week. ", "tag": "Gen ed"})
        card = result["cards"][0]
        self.assertEqual((card["code"], card["term"], card["tag"], card["reason"]),
                         ("ECON 103", "Fall 2026", "Gen ed", "Fits your week."))
        self.assertEqual(card["curriculum"], ["Social Science"])
        self.assertTrue(card["prerequisites"].startswith("No prerequisite information"))
        # Open sections first; the lab and cancelled lecture are left out.
        self.assertEqual([s["name"] for s in card["sections"]], ["B", "A"])
        open_section, full = card["sections"]
        self.assertEqual(open_section["schedule"], "Mon / Wed · 11:30 AM–12:20 PM; Fri · 9:00–9:50 AM")
        self.assertEqual((open_section["instructor"], open_section["location"], open_section["seats"]),
                         ("M. Zazworsky", "West 114", 2))
        self.assertEqual(full["schedule"], "Time to be announced")
        self.assertEqual(full["notes"], "Seats for FY; 10 for others. A lab section is also required. Pick one when registering.")

    def test_order_missing_and_unbacked_gen_ed(self):
        result = self.cards({"code": "ECON 241", "reason": "Stats.", "tag": "Major"},
                            {"code": "CS 99", "reason": "Absent."},
                            {"code": "CS 1", "reason": "Gen ed?", "tag": "Gen ed"})
        self.assertEqual([c["code"] for c in result["cards"]], ["ECON 241", "CS 1"])
        self.assertEqual(result["cards"][0]["prerequisites"], "ECON 103 with a C- or better")
        self.assertNotIn("restrictions", result["cards"][0])
        self.assertEqual(result["missing"], ["CS 99"])
        self.assertEqual(len(self.cards({"code": "ECON 241", "reason": "a"}, {"code": "econ 241", "reason": "b"})["cards"]), 1)
        # CS 1 has no curriculum tag, so a Gen ed label would be unsupported.
        self.assertEqual(result["untagged"], ["CS 1"])
        self.assertNotIn("tag", result["cards"][1])

    def test_restrictions_are_not_prerequisites(self):
        with sqlite3.connect(self.db) as con:
            con.executescript("""
                INSERT INTO course_prerequisites (course_id, code, enforced_text, enforced_type, catalog_prerequisite_text)
                VALUES ('010', 'ECON 103', 'No credit after ECON 241.', 'credit_exclusion', 'none.');
                UPDATE course_prerequisites SET enforced_text = 'Prerequisite: Prerequisites: ECON 103',
                    enforced_type = 'prerequisite' WHERE code = 'ECON 241';
            """)
        econ103, econ241 = self.cards({"code": "ECON 103", "reason": "a"}, {"code": "ECON 241", "reason": "b"})["cards"]
        self.assertEqual((econ103["prerequisites"], econ103["restrictions"]),
                         ("None listed in the catalog.", "No credit after ECON 241."))
        self.assertEqual(econ241["prerequisites"], "ECON 103")

    def test_failures(self):
        self.assertEqual(self.cards({"code": "CS 99", "reason": "x"})["status"], "no_cards")
        self.assertEqual(build_course_cards("absent", [{"code": "CS 1", "reason": "x"}], db_path=self.db)["status"], "term_not_found")
        for picks in ([], [{"code": "CS 1", "reason": "x"}] * 9, [{"code": "CS 1", "reason": "x", "tag": "Core"}]):
            with self.assertRaises(ValueError):
                self.cards(*picks)
