"""Unit tests for server/services/program_catalog.py:resolve_major_program/
resolve_minor_program (spec-4-4, spec-4-5, spec-4-7), covering every row of
the specs' I/O & Edge-Case Matrix via small synthetic fixtures -- no real
database needed.
"""
import json
import tempfile
import unittest
from pathlib import Path

from server.services.program_catalog import resolve_major_program, resolve_minor_program


class _ResolveProgramFixture:
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)

        self.programs_path = Path(self.directory.name) / "programs.json"
        self.programs_path.write_text(json.dumps([
            {"code": "CS", "name": "Computer Science - BA", "type": "major"},
            {"code": "GS", "name": "Globalization Studies", "type": "major"},
            {"code": "CS-M", "name": "Computer Science-M", "type": "minor"},
            {"code": "CLA-M", "name": "Classics-M", "type": "minor"},
        ]), encoding="utf-8")

        self.links_path = Path(self.directory.name) / "program_requirement_links.json"
        self.links_path.write_text(json.dumps({"programs": [
            {"code": "CS", "program_type": "major", "program_id": "computer-science-ba", "note": None},
            {"code": "GS", "program_type": "major", "program_id": None, "note": "needs review -- no scraped source."},
            {"code": "CS-M", "program_type": "minor", "program_id": "computer-science-minor", "note": None},
            {"code": "CLA-M", "program_type": "minor", "program_id": None, "note": "ambiguous -- no resolution_kind fits."},
        ]}), encoding="utf-8")


class ResolveMajorProgramTests(_ResolveProgramFixture, unittest.TestCase):

    def resolve(self, majors):
        return resolve_major_program(majors, programs_path=self.programs_path, catalog_links_path=self.links_path)

    def test_empty_majors_is_an_empty_list(self):
        self.assertEqual(self.resolve([]), [])

    def test_one_declared_major_with_authored_checklist_resolves(self):
        result = self.resolve([{"program": "Computer Science - BA", "status": "declared"}])
        self.assertEqual(result, [{
            "program": "Computer Science - BA",
            "program_status": "declared",
            "program_id": "computer-science-ba",
            "title": "Computer Science - BA",
        }])

    def test_two_selections_each_resolve_independently_in_list_order(self):
        result = self.resolve([
            {"program": "Globalization Studies", "status": "intended"},
            {"program": "Computer Science - BA", "status": "declared"},
        ])
        self.assertEqual(len(result), 2)
        # Order mirrors the profile's own list order -- not reordered by
        # declared/intended priority (spec-4-7).
        self.assertEqual(result[0]["program"], "Globalization Studies")
        self.assertEqual(result[0]["program_status"], "intended")
        self.assertIsNone(result[0]["program_id"])
        self.assertEqual(result[1]["program"], "Computer Science - BA")
        self.assertEqual(result[1]["program_status"], "declared")
        self.assertEqual(result[1]["program_id"], "computer-science-ba")

    def test_major_with_no_authored_program_id_carries_program_id_none(self):
        result = self.resolve([{"program": "Globalization Studies", "status": "declared"}])
        self.assertEqual(result, [{
            "program": "Globalization Studies",
            "program_status": "declared",
            "program_id": None,
            "title": "Globalization Studies",
        }])

    def test_unrecognized_program_name_fails_closed_to_program_id_none(self):
        # Defensive only -- update_profile already rejects this at save
        # time -- but must never raise or 500 if it's ever reached anyway.
        result = self.resolve([{"program": "Not A Real Program", "status": "declared"}])
        self.assertEqual(result, [{
            "program": "Not A Real Program",
            "program_status": "declared",
            "program_id": None,
            "title": "Not A Real Program",
        }])

    def test_an_unresolvable_entry_still_appears_rather_than_disappearing(self):
        result = self.resolve([
            {"program": "Computer Science - BA", "status": "declared"},
            {"program": "Not A Real Program", "status": "intended"},
        ])
        self.assertEqual(len(result), 2)
        self.assertIsNone(result[1]["program_id"])


class ResolveMinorProgramTests(_ResolveProgramFixture, unittest.TestCase):
    """Mirrors `ResolveMajorProgramTests` exactly (spec-4-5, spec-4-7) --
    same resolution logic, scoped to catalog `minor` entries via the shared
    fixture's `CS-M`/`CLA-M` rows."""

    def resolve(self, minors):
        return resolve_minor_program(minors, programs_path=self.programs_path, catalog_links_path=self.links_path)

    def test_empty_minors_is_an_empty_list(self):
        self.assertEqual(self.resolve([]), [])

    def test_one_declared_minor_with_authored_checklist_resolves(self):
        result = self.resolve([{"program": "Computer Science-M", "status": "declared"}])
        self.assertEqual(result, [{
            "program": "Computer Science-M",
            "program_status": "declared",
            "program_id": "computer-science-minor",
            "title": "Computer Science-M",
        }])

    def test_two_selections_each_resolve_independently_in_list_order(self):
        result = self.resolve([
            {"program": "Classics-M", "status": "intended"},
            {"program": "Computer Science-M", "status": "declared"},
        ])
        self.assertEqual(len(result), 2)
        self.assertEqual(result[0]["program"], "Classics-M")
        self.assertIsNone(result[0]["program_id"])
        self.assertEqual(result[1]["program"], "Computer Science-M")
        self.assertEqual(result[1]["program_id"], "computer-science-minor")

    def test_minor_with_no_authored_program_id_carries_program_id_none(self):
        result = self.resolve([{"program": "Classics-M", "status": "declared"}])
        self.assertEqual(result, [{
            "program": "Classics-M",
            "program_status": "declared",
            "program_id": None,
            "title": "Classics-M",
        }])

    def test_unrecognized_program_name_fails_closed_to_program_id_none(self):
        result = self.resolve([{"program": "Not A Real Program", "status": "declared"}])
        self.assertEqual(result, [{
            "program": "Not A Real Program",
            "program_status": "declared",
            "program_id": None,
            "title": "Not A Real Program",
        }])

    def test_major_name_is_not_resolved_by_the_minor_resolver(self):
        # A major-type catalog name ("Computer Science - BA") must not
        # resolve through resolve_minor_program, which only ever builds its
        # name->code map from `type == "minor"` entries.
        result = self.resolve([{"program": "Computer Science - BA", "status": "declared"}])
        self.assertEqual(result, [{
            "program": "Computer Science - BA",
            "program_status": "declared",
            "program_id": None,
            "title": "Computer Science - BA",
        }])


if __name__ == "__main__":
    unittest.main()
