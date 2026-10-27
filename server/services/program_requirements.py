"""Semantic search over CS program-requirement and Gettysburg Curriculum text, for the advising chat."""
from scripts.chroma_knowledge import search

MAX_RESULTS = 3


def search_program_requirements(query, *, embed_text=None, collection=None):
    """Return the nearest CS major/minor/Gettysburg Curriculum requirement passages for a free-text question.

    Status is ok or no_matches. The Chroma collection is built separately by
    scripts/chroma_knowledge.py; this only reads it, and never writes to it.
    Every match carries `id` and `program_id`; `program_id` is genuinely
    `None` (not an error, not coerced to "") for a Gettysburg Curriculum
    checksheet passage, which has no program_id in its stored metadata.
    """
    hits = search(query, embed_text=embed_text, collection=collection, n_results=MAX_RESULTS)
    matches = [{
        "text": hit["text"],
        "title": hit["metadata"].get("title"),
        "degree": hit["metadata"].get("degree"),
        "program_type": hit["metadata"].get("program_type"),
        "id": hit["id"],
        "program_id": hit["metadata"].get("program_id"),
    } for hit in hits]
    return {"status": "ok" if matches else "no_matches", "matches": matches}
