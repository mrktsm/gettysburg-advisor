"""Semantic search over all knowledge domains, for the advising chat."""
from scripts.index_knowledge import MAX_RESULTS, N_PER_DOMAIN, search_all


def search_knowledge(
    query,
    *,
    embed_text=None,
    collections=None,
    n_per_domain=N_PER_DOMAIN,
    max_results=MAX_RESULTS,
    knowledge=None,
):
    """Embed once, search every Chroma domain, merge by distance.

    Program hits are expanded to unique parent sections when available.
    Status is ok or no_matches. Collections are built by
    scripts/index_knowledge.py; this only reads them.
    """
    kwargs = dict(
        embed_text=embed_text,
        collections=collections,
        n_per_domain=n_per_domain,
        max_results=max_results,
    )
    if knowledge is not None:
        kwargs["knowledge"] = knowledge
    hits = search_all(query, **kwargs)
    matches = []
    for hit in hits:
        metadata = hit.get("metadata") or {}
        matches.append({
            "text": hit["text"],
            "title": metadata.get("title"),
            "domain": hit["domain"],
            "distance": hit["distance"],
            "degree": metadata.get("degree"),
            "program_type": metadata.get("program_type"),
            "document_type": metadata.get("document_type"),
            "parent_id": metadata.get("parent_id"),
            # The gettysburg.edu page this passage was scraped from, for the model to cite
            # (prompt.py). None for a domain with no single public page to point to --
            # "courses" is sourced from database/course_advising.db, not a scraped page.
            "source_url": metadata.get("source_url"),
            "expanded_from_parent": bool(hit.get("expanded_from_parent")),
        })
        if metadata.get("document_type") == "concept":
            # Concept passages are Wikipedia text; carry the source and the courses that teach it.
            matches[-1].update({
                "source_title": metadata.get("wikipedia_title"),
                "source_url": metadata.get("wikipedia_url"),
                "license": metadata.get("license"),
                "courses_covering": metadata.get("courses"),
            })
    return {"status": "ok" if matches else "no_matches", "matches": matches}
