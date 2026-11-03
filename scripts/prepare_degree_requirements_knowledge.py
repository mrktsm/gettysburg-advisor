"""Prepare section-based degree requirements passages offline; refresh with --fetch."""
import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
import re
from urllib.request import urlopen

if __package__:
    from .knowledge_records import OUTPUT, record, validate
else:
    from knowledge_records import OUTPUT, record, validate

URL = "https://www.gettysburg.edu/academics/curriculum/degree-requirements"
SNAPSHOT = OUTPUT / "sources/curriculum-degree-requirements.json"
PASSAGES = OUTPUT / "passages/general-curriculum/degree-requirements.jsonl"
LEGACY_MARKER = "For students who entered Gettysburg College prior to Fall 2025"
CURRENT = {"The Gettysburg Curriculum", "Modes of Inquiry", "Perspectives & Social Change",
           "Gettysburg Seminars", "First-Year Critical Skills", "Guidelines"}
LEGACY = {"Multiple Inquiries", "Integrative Thinking", "Communication Skills", "Informed Citizenship"}
EXPECTED = ["Credit System", "Requirements for the Degree", "The Gettysburg Curriculum",
            "Modes of Inquiry", "Perspectives & Social Change", "Gettysburg Seminars",
            "First-Year Critical Skills", "The Gettysburg Curriculum", "Guidelines",
            *["Multiple Inquiries", "Integrative Thinking", "Communication Skills", "Informed Citizenship"],
            "Major Requirements", "Optional Minor:", "Academic Internships"]


class DegreeParser(HTMLParser):
    """Capture body headings and complete paragraphs/list items, excluding site chrome."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth = 0
        self.capture = None
        self.blocks = []
        self.bodies = 0

    def handle_starttag(self, tag, attrs):
        if tag == "div" and "field--name-body" in dict(attrs).get("class", "").split():
            self.bodies += 1
            self.depth = 1
        elif self.depth and tag == "div":
            self.depth += 1
        if self.depth and tag in {"h2", "h3", "p", "li"}:
            if self.capture:
                raise ValueError("Nested body blocks; review degree requirements extraction")
            self.capture = (tag, [])
        if self.capture and tag == "br":
            self.capture[1].append(" ")

    def handle_data(self, data):
        if self.capture:
            self.capture[1].append(data)

    def handle_endtag(self, tag):
        if self.capture and self.capture[0] == tag:
            text = " ".join("".join(self.capture[1]).split())
            if text:
                self.blocks.append((tag, text))
            self.capture = None
        if tag == "div" and self.depth:
            self.depth -= 1


def parse_page(html):
    parser = DegreeParser()
    parser.feed(html)
    headings = [text for tag, text in parser.blocks if tag in {"h2", "h3"}]
    if parser.bodies != 1 or headings != EXPECTED:
        raise ValueError("Degree requirements headings changed; review before exporting")
    sections = []
    cohort = "unspecified"
    for tag, text in parser.blocks:
        if text == LEGACY_MARKER:
            cohort = "before-fall-2025"
            sections.append({"heading": "Prior to Fall 2025: Overview", "cohort": cohort, "blocks": [text]})
        elif tag in {"h2", "h3"}:
            if text in CURRENT:
                cohort = "entry-fall-2025-onward"
            elif text not in LEGACY:
                cohort = "unspecified"
            sections.append({"heading": text, "cohort": cohort, "blocks": []})
        elif sections and text not in sections[-1]["blocks"]:
            sections[-1]["blocks"].append(text)
    if not any(section["cohort"] == "before-fall-2025" for section in sections):
        raise ValueError("Missing pre-Fall 2025 boundary; review source")
    if any(not section["blocks"] for section in sections):
        raise ValueError("Empty degree requirements section")
    return sections


def passages(snapshot):
    records = []
    for order, section in enumerate(snapshot["sections"], 1):
        cohort = section["cohort"]
        metadata = dict(
            document_type="graduation_requirement", source_id="curriculum-degree-requirements",
            source_reference="knowledge/sources/curriculum-degree-requirements.json", source_url=URL,
            title="Curriculum: Degree Requirements", section=section["heading"], section_order=order,
            fetched_at=snapshot["fetched_at"], source_sha256=snapshot["response_sha256"],
            curriculum_version=cohort,
        )
        if cohort == "before-fall-2025":
            metadata.update(entry_term_before="Fall 2025",
                            applicability_basis="Explicit source marker: " + LEGACY_MARKER)
            label = "Students entering before Fall 2025"
        elif cohort == "entry-fall-2025-onward":
            metadata.update(entry_year_from=2025, entry_term_from="Fall 2025",
                            applicability_basis="Inferred from current curriculum terminology and placement before the explicit pre-Fall 2025 section; needs review.")
            label = "Fall 2025 onward (inferred; applicability needs review)"
        else:
            metadata["applicability_basis"] = "General degree policy; entry cohort not explicitly stated on source page."
            label = "General degree policy (entry cohort unspecified)"
        slug = re.sub(r"[^a-z0-9]+", "-", section["heading"].lower()).strip("-")
        text = "Curriculum: Degree Requirements\n" + label + "\n\n" + section["heading"] + "\n" + "\n".join(section["blocks"])
        item = record(f"curriculum:degree-requirements:{order}:{slug}", text, **metadata)
        if cohort == "before-fall-2025":
            item["metadata"]["applicability_status"] = "verified"
        records.append(item)
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    if args.fetch:
        with urlopen(URL, timeout=30) as response:
            raw = response.read()
        snapshot = {"source_url": URL, "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "response_sha256": hashlib.sha256(raw).hexdigest(), "sections": parse_page(raw.decode("utf-8"))}
        SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
        SNAPSHOT.with_suffix(".html").write_bytes(raw)
        SNAPSHOT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    records = passages(json.loads(SNAPSHOT.read_text(encoding="utf-8")))
    validate(records)
    PASSAGES.parent.mkdir(parents=True, exist_ok=True)
    PASSAGES.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n" for item in records), encoding="utf-8")
    print(f"Prepared {len(records)} degree requirements passages")


if __name__ == "__main__":
    main()
