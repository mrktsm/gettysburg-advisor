"""Resolves a profile's declared/intended majors/minors to
database/requirement_seeds.json `program_id`s (spec-4-4, spec-4-5, spec-4-7).

`resolve_major_program`/`resolve_minor_program` are the two functions Epic
4's Major/Minor Progress panels need to go from `data/programs/programs.json`
catalog names stored on a profile to the `program_id`(s)
`server/services/degree_progress.py:compute_program_progress` expects --
both are thin wrappers over the shared `_resolve_all_programs`, which is a
pure function, no I/O beyond reading the two static JSON files named below,
same `_PROGRAMS_PATH`-module-constant convention as `server/services/intake.py`.
"""
import json
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_PROGRAMS_PATH = _ROOT / "data" / "programs" / "programs.json"
_CATALOG_LINKS_PATH = _ROOT / "data" / "programs" / "program_requirement_links.json"


def _load_json(path):
    with Path(path).open("r", encoding="utf-8") as handle:
        return json.load(handle)


def _resolve_all_programs(selections, program_type, programs_path, catalog_links_path):
    """Resolve a profile's `majors`/`minors` list (`[{"program": str,
    "status": str}, ...]`, as saved by `server/services/intake.py:
    update_profile`) to one entry per selection (of the given catalog
    `program_type`, `"major"` or `"minor"`), in the profile's own list
    order (spec-4-7 -- a student can double/triple major or minor, and
    every selection gets its own panel tab, in the order the student
    entered them).

    Returns `[]` for an empty `selections` list (undecided; nothing to
    resolve). Otherwise, one dict per selection:
      - `{"program": name, "program_status": status, "program_id": None,
        "title": name}` -- the selection's catalog name doesn't resolve to
        a known code (defensive only -- `update_profile` already rejects
        this at save time) or its code resolves to a catalog entry with no
        authored `requirement_seeds.json` program (the
        `needs_review`/`ambiguous_programs` codes carried into
        `program_requirement_links.json` as `program_id: null`).
      - `{"program": name, "program_status": status, "program_id": str,
        "title": name}` -- a fully resolved selection.

    Never raises for a bad/unmatched name -- every failure path above
    collapses to that selection's own `program_id: None` entry, so the
    caller (`degree_progress._get_declared_program_progress_for_session`)
    can fail closed on that one entry without a 500, while every other
    selection still resolves normally.
    """
    if not selections:
        return []

    name_to_code = {
        entry["name"]: entry["code"]
        for entry in _load_json(programs_path)
        if entry["type"] == program_type
    }
    code_to_link = {entry["code"]: entry for entry in _load_json(catalog_links_path)["programs"]}

    resolved = []
    for selection in selections:
        program_name = selection.get("program")
        program_status = selection.get("status")
        code = name_to_code.get(program_name)
        link = code_to_link.get(code) if code is not None else None
        program_id = link["program_id"] if link is not None else None
        resolved.append({
            "program": program_name,
            "program_status": program_status,
            "program_id": program_id,
            "title": program_name,
        })
    return resolved


def resolve_major_program(majors, programs_path=_PROGRAMS_PATH, catalog_links_path=_CATALOG_LINKS_PATH):
    """`_resolve_all_programs` scoped to catalog `major` entries. See
    `_resolve_all_programs`'s docstring for the full contract."""
    return _resolve_all_programs(majors, "major", programs_path, catalog_links_path)


def resolve_minor_program(minors, programs_path=_PROGRAMS_PATH, catalog_links_path=_CATALOG_LINKS_PATH):
    """`_resolve_all_programs` scoped to catalog `minor` entries (spec-4-5,
    spec-4-7). See `_resolve_all_programs`'s docstring for the full
    contract."""
    return _resolve_all_programs(minors, "minor", programs_path, catalog_links_path)
