"""Read-only duplicate and requested-source audit of the local Chroma stores."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
URLS = [
    'https://www.gettysburg.edu/experience/support/center-student-success/academic-support/first-year-advising-registration-guide',
    'https://www.gettysburg.edu/experience/support/center-student-success/academic-support/advising',
    'https://www.gettysburg.edu/academics/curriculum/degree-requirements',
    'https://www.gettysburg.edu/academics/curriculum/ap-exam-equivalency',
    'https://www.gettysburg.edu/academics/curriculum/ib-transfer-credit-equivalency',
]


def audit(knowledge):
    result = {'requested_sources': {url: {} for url in URLS}, 'domains': {}}
    for path in sorted(knowledge.glob('vector-database/*/chroma/chroma.sqlite3')):
        domain = path.parent.parent.name
        with sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True) as db:
            rows = db.execute('select id, embedding_id from embeddings').fetchall()
            metadata = {}
            for row_id, key, value in db.execute('select id, key, string_value from embedding_metadata'):
                if value is not None:
                    metadata.setdefault(row_id, {})[key] = value
        ids = [item_id for _, item_id in rows]
        groups = {}
        for row_id, item_id in rows:
            meta = metadata.get(row_id, {})
            document = meta.get('chroma:document', meta.get('#document', ''))
            digest = hashlib.sha256(' '.join(document.split()).encode()).hexdigest() if document else meta.get('content_hash')
            if digest:
                groups.setdefault(digest, []).append(item_id)
        result['domains'][domain] = {
            'records': len(rows),
            'duplicate_ids': [key for key, n in Counter(ids).items() if n > 1],
            'repeated_content_groups': [group for group in groups.values() if len(group) > 1],
        }
        for url in URLS:
            matches = [item_id for row_id, item_id in rows if metadata.get(row_id, {}).get('source_url', '').rstrip('/') == url]
            if matches:
                result['requested_sources'][url][domain] = matches
    result['note'] = ('Repeated course descriptions with different catalog course IDs are retained. '
                      'Degree requirements already have a canonical preparer and source; reuse them. '
                      'Program-specific first-year recommendations remain in program sources; '
                      'the requested advising page adds general registration guidance.')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--knowledge', type=Path, default=ROOT / 'knowledge')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    report = audit(args.knowledge)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
