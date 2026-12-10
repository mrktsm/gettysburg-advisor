"""Raw SQL against course_advising.db (AD-1).

The sole module `course_lookup.py`/`term_lookup.py` run their queries
through, plus this story's new course-catalog reads (existence/validation
and the full client-facing listing). Every query here was moved verbatim
from those two services; callers keep their own shapes and status logic.
"""
from server.db import connect_readonly


def fetch_course_details(code, term, db_path):
    """Everything `get_course_details` needs for one exact code in one term,
    fetched inside a single consistent-snapshot transaction: the term row (or
    None if it doesn't exist), and every matching course listing with its
    prerequisites and term-scoped sections (each section's instructors and
    meetings, each meeting's days).

    Returns `{"term": row|None, "courses": [...]}` — `courses` is `[]` when
    the term exists but no course listing matches `code`.
    """
    connection = connect_readonly(db_path)
    try:
        connection.execute("BEGIN")

        def rows(sql, parameters):
            return [dict(row) for row in connection.execute(sql, parameters)]

        terms = rows("SELECT term, term_name FROM terms WHERE term = ?", (term,))
        if not terms:
            return {"term": None, "courses": []}

        courses = rows(
            "SELECT * FROM courses WHERE code = ? COLLATE NOCASE ORDER BY course_id, code",
            (code,),
        )
        for course in courses:
            course_id, listing_code = course["course_id"], course["code"]
            course["prerequisites"] = rows(
                "SELECT enforced_text, enforced_type, catalog_prerequisite_text, "
                "catalog_corequisite_text, catalog_exclusion_text "
                "FROM course_prerequisites WHERE course_id = ? AND code = ?",
                (course_id, listing_code))
            sections = rows(
                "SELECT * FROM sections WHERE course_id = ? AND course_code = ? "
                "AND term = ? ORDER BY class_number", (course_id, listing_code, term))
            for section in sections:
                key = (term, section["class_number"])
                section["instructors"] = [row["instructor_name"] for row in rows(
                    "SELECT instructor_name FROM section_instructors "
                    "WHERE term = ? AND class_number = ? ORDER BY id", key)]
                section["meetings"] = rows(
                    "SELECT * FROM section_meetings WHERE term = ? AND class_number = ? "
                    "ORDER BY id", key)
                for meeting in section["meetings"]:
                    meeting["days"] = [row["day"] for row in rows(
                        "SELECT day FROM meeting_days WHERE meeting_id = ? "
                        "ORDER BY CASE day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 "
                        "WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 "
                        "WHEN 'Sat' THEN 6 WHEN 'Sun' THEN 7 ELSE 8 END, day",
                        (meeting["id"],))]
            course["sections"] = sections
        return {"term": terms[0], "courses": courses}
    finally:
        connection.close()


def list_terms(db_path):
    """Every scraped term, for `get_term_matches` to filter in Python."""
    connection = connect_readonly(db_path)
    try:
        return [dict(row) for row in connection.execute(
            "SELECT term, term_name FROM terms ORDER BY term")]
    finally:
        connection.close()


def list_term_dates(db_path):
    """Every scraped term with the first and last day any of its sections meet, oldest first."""
    connection = connect_readonly(db_path)
    try:
        return [dict(row) for row in connection.execute(
            """SELECT t.term, t.term_name, MIN(s.start_date) AS first_day, MAX(s.end_date) AS last_day
               FROM terms t LEFT JOIN sections s ON s.term = t.term
               GROUP BY t.term ORDER BY t.term""")]
    finally:
        connection.close()


def course_row(course_id, code, db_path):
    """The `(course_id, code)` listing if it exists and isn't an
    administrative placeholder, else None — used to validate an intake
    course selection server-side regardless of what the client sent.
    """
    connection = connect_readonly(db_path)
    try:
        row = connection.execute(
            "SELECT course_id, code, title, subject FROM courses "
            "WHERE course_id = ? AND code = ? COLLATE NOCASE AND administrative = 0",
            (course_id, code),
        ).fetchone()
        return dict(row) if row else None
    finally:
        connection.close()


def list_courses(db_path):
    """Every non-administrative course listing, as `{course_id, code, title,
    subject}` — the full catalog the client fetches once for the intake
    course-search/browse field.
    """
    connection = connect_readonly(db_path)
    try:
        return [dict(row) for row in connection.execute(
            "SELECT course_id, code, title, subject FROM courses "
            "WHERE administrative = 0 ORDER BY subject, code")]
    finally:
        connection.close()


def section_meetings(term, code, section, db_path):
    """A section's weekly meetings in a term, as `{start_time, end_time, days}` rows with times as
    "HH:MM" and days like "Mon,Wed"; times are None when the meeting is TBA. An empty list means no
    such section that term.
    """
    connection = connect_readonly(db_path)
    try:
        return [dict(row) for row in connection.execute(
            """SELECT CASE WHEN m.tba THEN NULL ELSE m.start_time END AS start_time,
                      CASE WHEN m.tba THEN NULL ELSE m.end_time END AS end_time,
                      GROUP_CONCAT(d.day) AS days
               FROM sections s
               JOIN section_meetings m ON m.term = s.term AND m.class_number = s.class_number
               LEFT JOIN meeting_days d ON d.meeting_id = m.id
               WHERE s.term = ? AND s.course_code = ? AND s.section = ?
               GROUP BY m.id ORDER BY m.id""",
            (term, code, section))]
    finally:
        connection.close()
