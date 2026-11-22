"""Extract teachable concepts from course descriptions with an LLM (OpenRouter).

Step 1 of the concept-knowledge pipeline: concepts -> Wikipedia -> passages -> embed -> index.
Reads data/catalog/courses.json and writes, per subject:

  knowledge/sources/course-concepts/<SUBJECT>.json   one record per course (machine-readable)
  knowledge/sources/course-concepts/<SUBJECT>.md     concept -> courses table (for human review)

Results are cached by a hash of the description, model and prompt, so reruns only call the
model for new or changed courses. Use --refresh to redo everything.

  .venv/bin/python scripts/extract_course_concepts.py --subject CS
  .venv/bin/python scripts/extract_course_concepts.py --subject CS MATH --limit 5
  .venv/bin/python scripts/extract_course_concepts.py --all
"""
import argparse
import hashlib
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "data/catalog/courses.json"
OUTPUT = ROOT / "knowledge/sources/course-concepts"
ENV_FILE = ROOT / "server/.env"
CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_MODEL = "google/gemini-3.5-flash-lite"
MAX_CONCEPTS = 10
MIN_DESCRIPTION_WORDS = 8

PROMPT = f"""You extract the key teachable concepts from a college course description.

Return JSON: {{"concepts": [{{"term": "...", "context": "..."}}]}}

Rules:
- Return at most {MAX_CONCEPTS} concepts that the description names or clearly implies.
- Each concept must be a specific topic a student could look up in an encyclopedia,
  such as "linked list", "Turing machine", "Bayesian network", "supply and demand".
- "term" is the canonical, singular, lowercase name ("stack", not "stacks"; spell out
  abbreviations: "depth-first search", not "DFS").
- "context" is 1-4 words that disambiguate the term for an encyclopedia search, usually
  the field ("data structure", "operating systems", "economics").
- Do NOT return: course logistics (prerequisite, project, lab, team, emphasis, offered
  alternate years, instructor consent), skills like "written communication", generic
  umbrella words ("computer science", "programming", "mathematics"), names of
  programming languages unless the course is about that language, or one-off details.
- If the description names no teachable concepts (e.g. an internship or independent study),
  return {{"concepts": []}}.
- Return only the JSON object."""


def load_env(path=ENV_FILE):
    """Fill missing environment variables from server/.env (no extra dependency)."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


def fingerprint(course, model):
    text = "\n".join([PROMPT, model, course["title"] or "", course["description"] or ""])
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def clean_term(value):
    return re.sub(r"\s+", " ", str(value or "")).strip().lower()


def parse_concepts(content):
    """Validate the model's JSON: drop blanks and duplicates, enforce the cap."""
    data = json.loads(content)
    seen, concepts = set(), []
    for item in data.get("concepts", []):
        term = clean_term(item.get("term"))
        if not term or term in seen:
            continue
        seen.add(term)
        concepts.append({"term": term, "context": clean_term(item.get("context"))})
    return concepts[:MAX_CONCEPTS]


def call_model(client, course, model):
    user = f"Course: {course['code']} {course['title']}\nDescription: {course['description']}"
    response = client.post(CHAT_URL, headers={
        "Authorization": "Bearer " + os.environ["OPENROUTER_API_KEY"],
    }, json={
        "model": model,
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": user}],
    })
    response.raise_for_status()
    return parse_concepts(response.json()["choices"][0]["message"]["content"])


def has_content(course):
    return len((course.get("description") or "").split()) >= MIN_DESCRIPTION_WORDS


def load_cached(path):
    if not path.exists():
        return {}
    return {record["course_id"]: record for record in json.loads(path.read_text())["courses"]}


def write_review(path, subject, records):
    """Concept -> courses table, plus the courses that yielded nothing."""
    by_term = defaultdict(lambda: {"contexts": set(), "courses": []})
    for record in records:
        for concept in record["concepts"]:
            entry = by_term[concept["term"]]
            if concept["context"]:
                entry["contexts"].add(concept["context"])
            entry["courses"].append(record["code"])
    lines = [f"# {subject} concepts (review)", "",
             f"{len(by_term)} distinct concepts from {len(records)} courses.", "",
             "## Concepts", "", "| Concept | Context | Courses |", "|---|---|---|"]
    for term in sorted(by_term):
        entry = by_term[term]
        lines.append(f"| {term} | {', '.join(sorted(entry['contexts']))} | {', '.join(entry['courses'])} |")
    lines += ["", "## By course", ""]
    for record in records:
        terms = ", ".join(c["term"] for c in record["concepts"]) or "_none_"
        lines.append(f"- **{record['code']}** {record['title']}: {terms}")
    path.write_text("\n".join(lines) + "\n")


def run(subjects, *, model, limit=None, refresh=False, output=OUTPUT, catalog=CATALOG):
    import httpx

    courses = json.loads(Path(catalog).read_text())
    wanted = {s.upper() for s in subjects} if subjects else None
    by_subject = defaultdict(list)
    for course in courses:
        if wanted is None or course["subject"].upper() in wanted:
            by_subject[course["subject"]].append(course)
    if wanted and wanted - {s.upper() for s in by_subject}:
        sys.exit(f"No courses for subject(s): {', '.join(sorted(wanted - {s.upper() for s in by_subject}))}")

    output.mkdir(parents=True, exist_ok=True)
    called = 0
    with httpx.Client(timeout=60) as client:
        for subject, subject_courses in sorted(by_subject.items()):
            json_path = output / f"{subject}.json"
            cached = {} if refresh else load_cached(json_path)
            records = []
            for course in sorted(subject_courses, key=lambda c: (c["catalog_number"], c["course_id"])):
                if limit is not None and len(records) >= limit:
                    break
                key = fingerprint(course, model)
                record = cached.get(course["course_id"])
                if record and record["fingerprint"] == key:
                    records.append(record)
                    continue
                if has_content(course):
                    concepts, status = call_model(client, course, model), "ok"
                    called += 1
                else:
                    concepts, status = [], "skipped_no_description"
                records.append({
                    "course_id": course["course_id"], "code": course["code"], "title": course["title"],
                    "status": status, "fingerprint": key, "model": model, "concepts": concepts,
                })
                print(f"{course['code']}: {', '.join(c['term'] for c in concepts) or status}")
            json_path.write_text(json.dumps(
                {"subject": subject, "model": model, "courses": records}, indent=2) + "\n")
            write_review(output / f"{subject}.md", subject, records)
            print(f"-> {json_path.relative_to(ROOT)} and .md ({len(records)} courses)")
    print(f"Model calls this run: {called}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--subject", nargs="+", help="Subject codes, e.g. CS MATH")
    group.add_argument("--all", action="store_true", help="Every subject in the catalog")
    parser.add_argument("--model", default=None, help="OpenRouter model (default: OPENROUTER_MODEL or %s)" % DEFAULT_MODEL)
    parser.add_argument("--limit", type=int, help="Max courses per subject (for trial runs)")
    parser.add_argument("--refresh", action="store_true", help="Ignore the cache and re-extract")
    args = parser.parse_args(argv)
    load_env()
    if not os.environ.get("OPENROUTER_API_KEY"):
        sys.exit("OPENROUTER_API_KEY is not set (put it in server/.env).")
    model = args.model or os.environ.get("OPENROUTER_MODEL", DEFAULT_MODEL)
    run(None if args.all else args.subject, model=model, limit=args.limit, refresh=args.refresh)


if __name__ == "__main__":
    main()
