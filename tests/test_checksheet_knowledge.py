"""Offline checks for curriculum boundaries and applicability provenance."""
import json
import unittest

from scripts.prepare_checksheet_knowledge import SNAPSHOT, parse_page, passages


class ChecksheetTests(unittest.TestCase):
    def test_snapshot_preserves_rules_and_entry_cohort(self):
        records = passages(json.loads(SNAPSHOT.read_text(encoding="utf-8")))
        self.assertEqual(len(records), 5)
        for item in records:
            self.assertIn("cannot count", item["text"])
            self.assertIn("capstone", item["text"])
            self.assertEqual(item["metadata"]["entry_year_from"], 2025)
            self.assertIn("User confirmed", item["metadata"]["applicability_basis"])

    def test_incomplete_or_changed_html_fails(self):
        with self.assertRaises(ValueError):
            parse_page('<div class="field--name-body"><h3>Unexpected</h3><ul><li>Rule</li></ul></div>')


if __name__ == "__main__":
    unittest.main()
