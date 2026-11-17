"""Internal-consistency checks for data/programs/program_requirement_links.json
(spec-4-4) — the mapping server/services/program_catalog.py reads to turn a
profile's declared/intended major catalog name into a
database/requirement_seeds.json program_id. Mirrors
tests/test_program_sources.py's own structure for its sibling file.
"""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROGRAMS_PATH = ROOT / "data" / "programs" / "programs.json"
LINKS_PATH = ROOT / "data" / "programs" / "program_requirement_links.json"
SEEDS_PATH = ROOT / "database" / "requirement_seeds.json"


def _load(path):
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


class ProgramRequirementLinksConsistencyTests(unittest.TestCase):
    def setUp(self):
        self.programs = _load(PROGRAMS_PATH)
        document = _load(LINKS_PATH)
        self.meta = document["_meta"]
        self.entries = document["programs"]
        seeds = _load(SEEDS_PATH)
        self.seed_program_ids = {p["program_id"] for p in seeds["programs"] if p["program_id"] != "curriculum"}

    def test_meta_present(self):
        self.assertIn("description", self.meta)
        self.assertTrue(self.meta["description"].strip())

    def test_every_catalog_major_minor_code_appears_exactly_once(self):
        catalog_codes = [p["code"] for p in self.programs if p["type"] in ("major", "minor")]
        link_codes = [e["code"] for e in self.entries]
        self.assertEqual(sorted(link_codes), sorted(catalog_codes))
        self.assertEqual(len(link_codes), len(set(link_codes)), "a code appears more than once")

    def test_entry_count_matches_91(self):
        # 83 original + Data Science-M (DS-M), which was entirely absent
        # from programs.json -- not merely unmatched -- until that fix,
        # + FIN, FIN-S, BUS, COMM, COMM-M, PHP, and PSYCH-S, added later
        # for the same reason.
        self.assertEqual(len(self.entries), 91)

    def test_program_type_matches_catalog_type_for_every_code(self):
        catalog_type_by_code = {p["code"]: p["type"] for p in self.programs}
        for entry in self.entries:
            self.assertEqual(
                entry["program_type"], catalog_type_by_code[entry["code"]],
                f"{entry['code']}: program_type mismatch vs programs.json",
            )

    def test_every_non_null_program_id_exists_in_requirement_seeds(self):
        for entry in self.entries:
            if entry["program_id"] is not None:
                self.assertIn(
                    entry["program_id"], self.seed_program_ids,
                    f"{entry['code']}: program_id {entry['program_id']!r} not in requirement_seeds.json",
                )

    def test_every_null_entry_has_a_non_empty_note(self):
        for entry in self.entries:
            if entry["program_id"] is None:
                self.assertTrue(
                    entry.get("note") and entry["note"].strip(),
                    f"{entry['code']}: null program_id has no note explaining why",
                )

    def test_every_non_null_entry_has_no_note(self):
        for entry in self.entries:
            if entry["program_id"] is not None:
                self.assertIsNone(
                    entry.get("note"), f"{entry['code']}: resolved entry unexpectedly has a note",
                )

    def test_non_null_program_ids_are_each_used_exactly_once(self):
        used = [e["program_id"] for e in self.entries if e["program_id"] is not None]
        self.assertEqual(len(used), len(set(used)), "a program_id is linked from more than one code")

    def test_no_major_minor_requirement_seeds_program_is_left_unlinked(self):
        # Every major/minor program_id Story 4.3 authored should be reachable
        # from exactly one catalog code -- nothing silently orphaned.
        used = {e["program_id"] for e in self.entries if e["program_id"] is not None}
        self.assertEqual(used, self.seed_program_ids)


if __name__ == "__main__":
    unittest.main()
