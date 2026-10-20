"""Offline checks for complete CS program boundaries and source provenance."""
import json
import unittest
from scripts.prepare_cs_program_knowledge import SNAPSHOT, extract_sections, passages


class CSProgramTests(unittest.TestCase):
    def test_programs_keep_their_own_rules(self):
        records = passages(json.loads(SNAPSHOT.read_text(encoding="utf-8")))
        self.assertEqual(len(records), 3)
        ba, bs, minor = [r["text"] for r in records]
        self.assertIn("Eleven courses", ba)
        self.assertIn("Fifteen courses", bs)
        self.assertNotIn("Four Formal or Natural Science", ba)
        self.assertIn("Four Formal or Natural Science", bs)
        self.assertIn("not including Math 207 or Math 215", ba)
        self.assertIn("CS 440 do not count", minor)
        self.assertIn("no S/U", minor)
        self.assertNotIn("First Year Advising", minor)
        self.assertNotIn("Eleven courses", minor)
        for record in records:
            metadata = record["metadata"]
            self.assertNotIn("entry_year_from", metadata)
            self.assertEqual(metadata["applicability_status"], "verified")
            self.assertEqual(metadata["entry_cohort_scope"], "all_entry_years")
            self.assertIn("User confirmed", metadata["applicability_basis"])

    def test_missing_boundaries_fail(self):
        with self.assertRaises(ValueError):
            extract_sections("<p>Computer Science Major, BA</p><p>Some text</p>")


if __name__ == "__main__":
    unittest.main()
