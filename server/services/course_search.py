"""Find courses offered in a term, to build a list of candidates for the student."""
import re

from server.db import connect_readonly

MAX_RESULTS = 20


def _words(value):
    return re.findall(r"[a-z0-9]+", value.casefold())


def search_courses(term, *, subject=None, query=None, curriculum=None, level=None, db_path):
    """Return courses with active sections in a term that match every given filter.

    At least one filter is required, so a search never dumps the whole catalog.
    `curriculum` matches a Gettysburg Curriculum tag by code (GQR) or by words in
    its name (quantitative reasoning). `level` is the hundreds digit, e.g. 200.
    Status is ok, no_matches, or term_not_found; invalid inputs raise ValueError.
    """
    if not isinstance(term, str) or not term.strip():
        raise ValueError("term must be a non-empty string")
    filters = {"subject": subject, "query": query, "curriculum": curriculum, "level": level}
    for name, value in filters.items():
        if value is not None and (not isinstance(value, str) or not _words(value)):
            raise ValueError(f"{name} must be a non-empty string")
    if all(value is None for value in filters.values()):
        raise ValueError("Supply at least one filter")
    if level is not None and not re.fullmatch(r"\s*[1-9]00\s*", level):
        raise ValueError("level must be a hundreds level such as 200")

    term = term.strip()
    clauses = ["s.term = ?", "c.administrative = 0", "COALESCE(s.class_status, 'Active') != 'Cancelled'"]
    parameters = [term]
    if subject is not None:
        clauses.append("c.subject = ? COLLATE NOCASE")
        parameters.append(subject.strip())
    if level is not None:
        clauses.append("substr(c.catalog_number, 1, 1) = ?")
        parameters.append(level.strip()[0])
    if query is not None:
        # Every word must appear somewhere in the title or description.
        for word in _words(query):
            clauses.append("(c.title LIKE ? OR COALESCE(c.description, '') LIKE ?)")
            parameters += [f"%{word}%", f"%{word}%"]
    if curriculum is not None:
        words = _words(curriculum)
        tag_match = " AND ".join("LOWER(v.value_descr) LIKE ?" for _ in words)
        clauses.append(
            "EXISTS (SELECT 1 FROM course_attributes a JOIN attribute_values v "
            "ON v.attribute = a.attribute AND v.value = a.value "
            "WHERE a.course_id = c.course_id AND a.code = c.code AND a.attribute = 'GBC' "
            f"AND (a.value = ? COLLATE NOCASE OR ({tag_match})))")
        parameters += [curriculum.strip()] + [f"%{word}%" for word in words]

    connection = connect_readonly(db_path)
    try:
        if not connection.execute("SELECT 1 FROM terms WHERE term = ?", (term,)).fetchone():
            return {"status": "term_not_found", "term": term, "matches": []}
        rows = [dict(row) for row in connection.execute(
            "SELECT c.course_id, c.code, c.title, c.credits_min AS credits, "
            "COUNT(*) AS sections, SUM(COALESCE(s.seats_available, 0)) AS open_seats "
            "FROM courses c JOIN sections s ON s.course_id = c.course_id AND s.course_code = c.code "
            f"WHERE {' AND '.join(clauses)} AND COALESCE(s.enrollment_section, 1) = 1 "
            "GROUP BY c.course_id, c.code ORDER BY c.subject, CAST(c.catalog_number AS INTEGER), c.code "
            f"LIMIT {MAX_RESULTS + 1}", parameters)]
        for row in rows:
            # "MI-Formal Science" is the catalog's shorthand for a Multiple Inquiry area.
            row["curriculum"] = [tag["value_descr"].removeprefix("MI-") for tag in connection.execute(
                "SELECT v.value_descr FROM course_attributes a JOIN attribute_values v "
                "ON v.attribute = a.attribute AND v.value = a.value "
                "WHERE a.course_id = ? AND a.code = ? AND a.attribute = 'GBC' ORDER BY v.value",
                (row["course_id"], row["code"]))]
            del row["course_id"]
    finally:
        connection.close()
    return {"status": "ok" if rows else "no_matches", "term": term,
            "matches": rows[:MAX_RESULTS], "truncated": len(rows) > MAX_RESULTS}
