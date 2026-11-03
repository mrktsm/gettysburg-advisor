"""Resolves a profile's declared/intended majors/minors to a
database/requirement_seeds.json `program_id` (spec-4-4, spec-4-5).

`resolve_major_program`/`resolve_minor_program` are the two functions Epic
4's Major/Minor Progress panels need to go from `data/programs/programs.json`
catalog names stored on a profile to the `program_id`
`server/services/degree_progress.py:compute_program_progress` expects --
both are thin wrappers over the shared `_resolve_program`, which is a pure
function, no I/O beyond reading the two static JSON files named below, same
`_PROGRAMS_PATH`-module-constant convention as `server/services/intake.py`.
"""
import json
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_PROGRAMS_PATH = _ROOT / "data" / "programs" / "programs.json"
_CATALOG_LINKS_PATH = _ROOT / "data" / "programs" / "program_requirement_links.json"


def _load_json(path):
    with Path(path).open("r", encoding="utf-8") as handle:
        return json.load(handle)


def _resolve_program(selections, program_type, programs_path, catalog_links_path):
    """Resolve a profile's `majors`/`minors` list (`[{"program": str,
    "status": str}, ...]`, as saved by `server/services/intake.py:
    update_profile`) to the one program (of the given catalog `program_type`,
    `"major"` or `"minor"`) whose progress should be shown.

    Priority (Boundaries & Constraints, spec-4-4, mirrored unchanged by
    spec-4-5 for minors): the first entry with `status == "declared"`, in
    list order; if none is declared, the first entry with
    `status == "intended"`, in list order. An empty `selections` list means
    "undecided."

    Returns one of:
      - `None` -- `selections` is empty (undecided; nothing to resolve).
      - `{"program_id": None}` -- an entry was chosen, but either its
        catalog name doesn't resolve to a known code (defensive only --
        `update_profile` already rejects this at save time) or its code
        resolves to a catalog entry with no authored `requirement_seeds.json`
        program (the `needs_review`/`ambiguous_programs` codes carried into
        `program_requirement_links.json` as `program_id: null`).
      - `{"program_id": str, "title": str}` -- the resolved program_id and
        its catalog name (used as the panel title).

    Never raises for a bad/unmatched name -- every failure path above
    collapses to the single `{"program_id": None}` "unavailable" outcome,
    so the caller (`degree_progress.get_major_progress_for_session`/
    `get_minor_progress_for_session`) can fail closed without a 500.
    """
    if not selections:
        return None

    chosen = next((m for m in selections if m.get("status") == "declared"), None)
    if chosen is None:
        chosen = next((m for m in selections if m.get("status") == "intended"), None)
    if chosen is None:
        # Defensive only: `selections` is non-empty but every entry has some
        # other status than 'declared'/'intended' -- shouldn't happen since
        # `update_profile` only ever accepts those two, but fails closed
        # rather than crashing if it ever does.
        return {"program_id": None}

    program_name = chosen.get("program")

    name_to_code = {
        entry["name"]: entry["code"]
        for entry in _load_json(programs_path)
        if entry["type"] == program_type
    }
    code = name_to_code.get(program_name)
    if code is None:
        return {"program_id": None}

    code_to_link = {entry["code"]: entry for entry in _load_json(catalog_links_path)["programs"]}
    link = code_to_link.get(code)
    if link is None or link.get("program_id") is None:
        return {"program_id": None}

    return {"program_id": link["program_id"], "title": program_name}


def resolve_major_program(majors, programs_path=_PROGRAMS_PATH, catalog_links_path=_CATALOG_LINKS_PATH):
    """`_resolve_program` scoped to catalog `major` entries. See
    `_resolve_program`'s docstring for the full contract."""
    return _resolve_program(majors, "major", programs_path, catalog_links_path)


def resolve_minor_program(minors, programs_path=_PROGRAMS_PATH, catalog_links_path=_CATALOG_LINKS_PATH):
    """`_resolve_program` scoped to catalog `minor` entries (spec-4-5). See
    `_resolve_program`'s docstring for the full contract."""
    return _resolve_program(minors, "minor", programs_path, catalog_links_path)
