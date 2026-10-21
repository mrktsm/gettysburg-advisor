"""Prepare CS BA/BS/minor passages using only the official website snapshot."""
import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
from urllib.request import urlopen

if __package__:
    from .prepare_knowledge_samples import OUTPUT, record, validate
else:
    from prepare_knowledge_samples import OUTPUT, record, validate

URL = "https://www.gettysburg.edu/academics/all-programs/computer-science/curriculum"
SNAPSHOT = OUTPUT / "snapshots/cs-major-minor.json"
MARKERS = ["Computer Science Major, BA", "Computer Science Major, BS", "Computer Science Minor",
           "First Year Advising and Registration recommendations"]


class TextParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.skip = [], None

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.skip = tag
        if tag in {"p", "li", "div", "br", "h1", "h2", "h3", "h4"}:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag == self.skip:
            self.skip = None
        if tag in {"p", "li", "div", "h1", "h2", "h3", "h4"}:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def extract_sections(html):
    parser = TextParser()
    parser.feed(html)
    lines = [" ".join(line.split()) for line in "".join(parser.parts).splitlines() if line.strip()]
    lines = [line for line in lines if line not in {"Back to Top", "Expand All", "Collapse All"}]
    positions = []
    for marker in MARKERS:
        matches = [i for i, line in enumerate(lines) if line == marker]
        if len(matches) != 1:
            raise ValueError(f"Changed or ambiguous CS heading: {marker}")
        positions.append(matches[0])
    if positions != sorted(set(positions)):
        raise ValueError("CS boundaries changed; review extraction")
    sections = {name: "\n".join(lines[start:end]) for name, start, end in
                zip(("ba", "bs", "minor"), positions, positions[1:])}
    if any(len(text.splitlines()) < 2 for text in sections.values()):
        raise ValueError("Empty requirement section")
    return sections


def passages(snapshot):
    sections = snapshot["sections"]
    records = []
    for kind in ("ba", "bs", "minor"):
        body = sections[kind]  # Each current section includes its own complete notes.
        metadata = dict(document_type="program_requirement", source_id="cs-major-minor-current",
                        source_reference="knowledge/snapshots/cs-major-minor.json", source_url=URL,
                        title=f"Computer Science {kind.upper() if kind != 'minor' else kind}",
                        section="Complete requirements and shared restrictions", section_order=1,
                        program_id=f"computer-science-{kind}", program_type="minor" if kind == "minor" else "major",
                        fetched_at=snapshot["fetched_at"], source_sha256=snapshot["response_sha256"])
        if kind != "minor":
            metadata["degree"] = kind.upper()
        item = record(f"program:cs-web:{kind}:requirements", metadata["title"] + "\n\n" + body, **metadata)
        item["metadata"].update(
            applicability_status="verified",
            entry_cohort_scope="all_entry_years",
            applicability_basis="User confirmed on 2026-10-20 that CS major and minor requirements apply regardless of entry year; not explicitly stated on source page.",
        )
        records.append(item)
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="refresh official CS page snapshot")
    if parser.parse_args().fetch:
        with urlopen(URL, timeout=30) as response:
            raw = response.read()
        snapshot = {"source_url": URL, "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "response_sha256": hashlib.sha256(raw).hexdigest(), "sections": extract_sections(raw.decode("utf-8"))}
        SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
        SNAPSHOT.with_suffix(".html").write_bytes(raw)
        SNAPSHOT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    records = passages(snapshot)
    validate(records)
    programs = OUTPUT / "programs"
    programs.mkdir(exist_ok=True)
    (programs / "computer-science.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")
    print(f"Prepared {len(records)} website-only CS passages; all-entry-year applicability confirmed by user")


if __name__ == "__main__":
    main()
