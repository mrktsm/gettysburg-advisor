"""Checks for degree policy coverage and the mid-section cohort boundary."""
import json
import unittest

from scripts.knowledge_records import validate
from scripts.prepare_degree_requirements_knowledge import (
    EXPECTED, LEGACY_MARKER, SNAPSHOT, parse_page, passages,
)


class DegreeRequirementsTests(unittest.TestCase):
    def test_saved_source_keeps_rules_and_exceptions(self):
        records = passages(json.loads(SNAPSHOT.read_text(encoding="utf-8")))
        validate(records)
        by_heading = {item["metadata"]["section"]: item for item in records}
        degree = by_heading["Requirements for the Degree"]["text"]
        for rule in ("32 course units", "36 course units", "GPA of 2.00", "in residence"):
            self.assertIn(rule, degree)
        self.assertIn("Half unit and quarter unit courses may be accumulated", by_heading["Credit System"]["text"])
        guidelines = by_heading["Guidelines"]
        self.assertIn("two distinct courses", guidelines["text"])
        self.assertIn("Satisfactory/Unsatisfactory", guidelines["text"])
        self.assertNotIn(LEGACY_MARKER, guidelines["text"])
        self.assertEqual(guidelines["metadata"]["applicability_status"], "needs_review")
        self.assertIn("AP Credit can be used for one", by_heading["Perspectives & Social Change"]["text"])
        for heading in ("Multiple Inquiries", "Integrative Thinking", "Communication Skills", "Informed Citizenship"):
            metadata = by_heading[heading]["metadata"]
            self.assertEqual(metadata["entry_term_before"], "Fall 2025")
            self.assertNotIn("entry_year_from", metadata)
            self.assertEqual(metadata["applicability_status"], "verified")
        for heading in ("Major Requirements", "Optional Minor:", "Academic Internships"):
            metadata = by_heading[heading]["metadata"]
            self.assertEqual(metadata["curriculum_version"], "unspecified")
            self.assertNotIn("entry_term_before", metadata)

    def test_parser_splits_marker_inside_guidelines_and_ignores_chrome(self):
        blocks = []
        for heading in EXPECTED:
            blocks.append(f"<h3>{heading}</h3><p>Content for {heading}</p>")
            if heading == "Guidelines":
                blocks.append(f"<p><strong>{LEGACY_MARKER}</strong></p><p>Legacy overview</p>")
        html = '<p>Navigation</p><div class="field--name-body">' + "".join(blocks) + '</div><p>Footer</p>'
        sections = parse_page(html)
        guidelines = next(s for s in sections if s["heading"] == "Guidelines")
        self.assertEqual(guidelines["blocks"], ["Content for Guidelines"])
        legacy = next(s for s in sections if s["heading"] == "Prior to Fall 2025: Overview")
        self.assertEqual(legacy["blocks"], [LEGACY_MARKER, "Legacy overview"])
        self.assertEqual(sum(s["heading"] == "The Gettysburg Curriculum" for s in sections), 2)
        self.assertNotIn("Footer", str(sections))
        with self.assertRaises(ValueError):
            parse_page(html.replace(LEGACY_MARKER, "Changed cohort boundary"))
        with self.assertRaises(ValueError):
            parse_page(html.replace("<h3>Credit System</h3>", "<h3>Changed heading</h3>"))


if __name__ == "__main__":
    unittest.main()
