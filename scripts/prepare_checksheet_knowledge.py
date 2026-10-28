"""Prepare curriculum checksheet passages; fetch only with explicit --fetch."""
import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
from urllib.request import urlopen

if __package__:
    from .knowledge_records import OUTPUT, record, validate
else:
    from knowledge_records import OUTPUT, record, validate

URL = "https://www.gettysburg.edu/academics/curriculum/checksheet"
SNAPSHOT = OUTPUT / "sources/curriculum-checksheet.json"
CHECKSHEET_PASSAGES = OUTPUT / "passages/general-curriculum/checksheet.jsonl"
HEADINGS = ["First-Year Critical Skills", "Gettysburg Seminars", "Modes of Inquiry",
            "Perspectives & Social Change", "Notes:"]


class ChecksheetParser(HTMLParser):
    """Extract headings and list items from the page's main body field only."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth = 0
        self.capture = None
        self.sections = {}
        self.heading = None

    def handle_starttag(self, tag, attrs):
        classes = dict(attrs).get("class", "").split()
        if tag == "div" and "field--name-body" in classes:
            if self.sections or self.depth:
                raise ValueError("Multiple body fields; review checksheet structure")
            self.depth = 1
        elif self.depth and tag == "div":
            self.depth += 1
        if self.depth and tag in {"h3", "li"}:
            if self.capture:
                raise ValueError("Nested list/heading; review extraction")
            self.capture = (tag, [])

    def handle_data(self, data):
        if self.capture:
            self.capture[1].append(data)

    def handle_endtag(self, tag):
        if self.capture and tag == self.capture[0]:
            text = " ".join("".join(self.capture[1]).split())
            if tag == "h3":
                if text in self.sections:
                    raise ValueError("Duplicate heading")
                self.heading = text
                self.sections[text] = []
            elif self.heading:
                self.sections[self.heading].append(text)
            self.capture = None
        if tag == "div" and self.depth:
            self.depth -= 1


def parse_page(html):
    parser = ChecksheetParser()
    parser.feed(html)
    if list(parser.sections) != HEADINGS or any(not items for items in parser.sections.values()):
        raise ValueError("Checksheet headings/content changed; review before exporting")
    return parser.sections


def passages(snapshot):
    sections = snapshot["sections"]
    if list(sections) != HEADINGS or any(not items for items in sections.values()):
        raise ValueError("Incomplete snapshot")
    records = []
    for order, heading in enumerate(HEADINGS, 1):
        body = heading + "\n" + "\n".join(sections[heading])
        if heading != "Notes:":
            body += "\n\nNotes:\n" + "\n".join(sections["Notes:"])
        item = record(
            f"curriculum:entry-fall-2025:checksheet:{order}", "Curriculum Checksheet\n\n" + body,
            document_type="graduation_requirement", source_id="curriculum-checksheet",
            source_reference="knowledge/sources/curriculum-checksheet.json", source_url=URL,
            title="Curriculum Checksheet", section=heading, section_order=order,
            fetched_at=snapshot["fetched_at"], source_sha256=snapshot["response_sha256"],
            entry_year_from=2025, entry_term_from="Fall 2025", curriculum_version="entry-fall-2025-onward",
            applicability_basis="User confirmed Fall 2025 entrants and later on 2026-10-20; not stated on checksheet itself.",
        )
        item["metadata"]["applicability_status"] = "verified"
        records.append(item)
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="refresh official page snapshot")
    if parser.parse_args().fetch:
        with urlopen(URL, timeout=30) as response:
            raw = response.read()
        snapshot = {"source_url": URL, "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "response_sha256": hashlib.sha256(raw).hexdigest(), "sections": parse_page(raw.decode("utf-8"))}
        SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
        SNAPSHOT.with_suffix(".html").write_bytes(raw)
        SNAPSHOT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    records = passages(json.loads(SNAPSHOT.read_text(encoding="utf-8")))
    validate(records)
    CHECKSHEET_PASSAGES.parent.mkdir(parents=True, exist_ok=True)
    CHECKSHEET_PASSAGES.write_text(
        "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in records), encoding="utf-8")
    print(f"Prepared {len(records)} checksheet passages for Fall 2025 entrants and later")


if __name__ == "__main__":
    main()
