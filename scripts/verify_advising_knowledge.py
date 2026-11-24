"""Verify stored documents/vectors and smoke-test retrieval for all five requested sources."""
import json
from pathlib import Path
import sys

from nomic import embed

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.embed_knowledge import embed_texts, passages
from scripts.index_knowledge import KNOWLEDGE, open_collection, search


def main():
    records = passages(domain='general-curriculum')
    collection = open_collection(domain='general-curriculum')
    stored = collection.get(include=['documents', 'metadatas', 'embeddings'])
    expected = {r['id']: r for r in records}
    vectors = {r['id']: r['embedding'] for r in map(json.loads, (KNOWLEDGE / 'embeddings/general-curriculum/embeddings.jsonl').read_text().splitlines())}
    assert len(stored['ids']) == len(set(stored['ids'])) == len(records)
    assert set(stored['ids']) == set(expected)
    for item_id, document, meta, vector in zip(stored['ids'], stored['documents'], stored['metadatas'], stored['embeddings']):
        assert document == expected[item_id]['text'], item_id
        assert meta['content_hash'] == expected[item_id]['metadata']['content_hash'], item_id
        assert len(vector) == len(vectors[item_id]) == 768
        assert max(abs(float(a)-b) for a,b in zip(vector,vectors[item_id])) < 1e-6, item_id
    queries = [
        ('What Gettysburg credit and curriculum requirement does AP Computer Science A satisfy?', 'ap-exam-equivalency'),
        ('What credit does IB Spanish B higher level with a score of 5 receive?', 'ib-transfer-credit-equivalency'),
        ('When does the incoming Class of 2030 register for first semester courses?', 'first-year-advising-registration-guide'),
        ('Who is my faculty advisor until I declare a major, and can sophomores change advisors?', 'academic-support/advising'),
        ('How many course units and what GPA are required to graduate with a Bachelor of Arts?', 'degree-requirements'),
    ]
    # The model is already cached by the embedding stage; query without downloads.
    query_vectors = embed_texts([q for q,_ in queries], 'search_query',
                               lambda **kwargs: embed.text(**kwargs, allow_download=False))
    results = []
    for (query, source), vector in zip(queries, query_vectors):
        hits = search(collection=collection, query_embedding=vector, n_results=5, domain='general-curriculum')
        rank = next((i for i,h in enumerate(hits,1) if source in h['metadata'].get('source_url','')), None)
        results.append({'query': query, 'expected_source': source, 'source_rank': rank,
                        'top_hits': [{'id': h['id'], 'source_url': h['metadata'].get('source_url'),
                                      'distance': h['distance']} for h in hits]})
        print(source, 'rank', rank, flush=True)
    report = {'indexed_records': len(records), 'documents_and_vectors_match': True,
              'duplicate_ids': 0, 'missing_records': 0, 'stale_records': 0,
              'retrieval_queries': results,
              'all_requested_sources_retrieved': all(r['source_rank'] is not None for r in results)}
    (KNOWLEDGE / 'reports/advising-verification.json').write_text(json.dumps(report,indent=2)+'\n')
    assert report['all_requested_sources_retrieved'], 'A requested source was not found within the top five hits'


if __name__ == '__main__':
    main()
