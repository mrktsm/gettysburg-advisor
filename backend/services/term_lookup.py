"""Resolve semester names using stored terms, without inventing term IDs."""
import re
from backend.db import connect_readonly


def _words(value):
    return re.findall(r"[a-z0-9]+", value.casefold())


def get_term_matches(query, *, db_path):
    """Return all terms matching an ID or name tokens; partial names may be ambiguous."""
    if not isinstance(query, str) or not _words(query):
        raise ValueError("query must contain a term ID or semester name")
    words = _words(query)
    connection = connect_readonly(db_path)
    try:
        terms = [dict(row) for row in connection.execute(
            "SELECT term, term_name FROM terms ORDER BY term")]
    finally:
        connection.close()
    matches = [term for term in terms if query.strip() == term["term"]]
    if not matches:
        matches = [term for term in terms
                   if all(word in _words(term["term_name"] or "") for word in words)]
    return {"status": "ok" if len(matches) == 1 else "ambiguous" if matches else "term_not_found",
            "query": query.strip(), "matches": matches}
