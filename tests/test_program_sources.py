"""Internal-consistency checks for data/programs/program_sources.json
(spec-4-2) — the mapping Story 4.3 reads to know which scraped
knowledge/sources/program-curricula file (if any) backs each
programs.json major/minor entry.
"""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROGRAMS_PATH = ROOT / "data" / "programs" / "programs.json"
MAPPING_PATH = ROOT / "data" / "programs" / "program_sources.json"
CURRICULA_DIR = ROOT / "knowledge" / "sources" / "program-curricula"


def _load(path):
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


class ProgramSourcesConsistencyTests(unittest.TestCase):
    def setUp(self):
        self.programs = _load(PROGRAMS_PATH)
        document = _load(MAPPING_PATH)
        self.meta = document["_meta"]
        self.entries = document["programs"]

    def test_meta_documents_status_values_and_research_freshness(self):
        self.assertIn("description", self.meta)
        self.assertEqual(self.meta["valid_statuses"], ["matched", "needs_review"])
        self.assertIn("researched_at", self.meta)

    def test_every_catalog_major_minor_code_appears_exactly_once(self):
        catalog_codes = [p["code"] for p in self.programs if p["type"] in ("major", "minor")]
        mapping_codes = [e["code"] for e in self.entries]
        self.assertEqual(sorted(mapping_codes), sorted(catalog_codes))
        self.assertEqual(len(mapping_codes), len(set(mapping_codes)), "a code appears more than once")

    def test_every_matched_entry_scraped_file_exists_on_disk(self):
        for entry in self.entries:
            if entry["status"] == "matched":
                self.assertTrue(
                    entry["scraped_file"], f"{entry['code']}: matched but scraped_file is falsy"
                )
                self.assertTrue(
                    (CURRICULA_DIR / entry["scraped_file"]).is_file(),
                    f"{entry['code']}: scraped_file {entry['scraped_file']!r} does not exist",
                )

    def test_every_needs_review_entry_has_null_scraped_file_and_a_real_note(self):
        for entry in self.entries:
            if entry["status"] == "needs_review":
                self.assertIsNone(
                    entry["scraped_file"], f"{entry['code']}: needs_review but scraped_file is not null"
                )
                self.assertTrue(
                    entry.get("note") and entry["note"].strip(),
                    f"{entry['code']}: needs_review entry has no note explaining what was checked",
                )

    def test_status_is_always_one_of_the_two_valid_values(self):
        for entry in self.entries:
            self.assertIn(entry["status"], ("matched", "needs_review"))


if __name__ == "__main__":
    unittest.main()
