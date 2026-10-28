"""Semantic search over all knowledge domains, for the advising chat."""
from scripts.embed_knowledge import embed_query
from scripts.index_knowledge import DOMAINS, search

N_PER_DOMAIN = 3
MAX_RESULTS = 6


def search_knowledge(
    query,
    *,
    embed_text=None,
    collections=None,
    n_per_domain=N_PER_DOMAIN,
    max_results=MAX_RESULTS,
):
    """Embed once, search every Chroma domain, merge by distance.

    Status is ok or no_matches. Collections are built by
    scripts/index_knowledge.py; this only reads them.
    """
    text = query.strip() if isinstance(query, str) else ""
    if not text:
        raise ValueError("Question must not be blank")

    vector = embed_query(text, embed_text)
    domains = list(collections) if collections is not None else list(DOMAINS)
    combined = []
    for domain in domains:
        collection = None if collections is None else collections.get(domain)
        if collections is not None and collection is None:
            continue
        hits = search(
            embed_text=embed_text,
            collection=collection,
            n_results=n_per_domain,
            domain=domain,
            query_embedding=vector,
        )
        for hit in hits:
            metadata = hit.get("metadata") or {}
            combined.append({
                "id": hit["id"],
                "text": hit["text"],
                "title": metadata.get("title"),
                "domain": domain,
                "distance": hit["distance"],
                "degree": metadata.get("degree"),
                "program_type": metadata.get("program_type"),
                "document_type": metadata.get("document_type"),
            })

    combined.sort(key=lambda item: item["distance"])
    matches = []
    seen = set()
    for item in combined:
        if item["id"] in seen:
            continue
        seen.add(item["id"])
        matches.append({
            "text": item["text"],
            "title": item["title"],
            "domain": item["domain"],
            "distance": item["distance"],
            "degree": item["degree"],
            "program_type": item["program_type"],
            "document_type": item["document_type"],
        })
        if len(matches) >= max_results:
            break

    return {"status": "ok" if matches else "no_matches", "matches": matches}
