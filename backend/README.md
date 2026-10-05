# Shared backend

Python 3.10+ and FastAPI. No OpenRouter required for course lookup.

## Setup and run

Run these commands from the repository root:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-dev.txt
cp backend/.env.example backend/.env
.venv/bin/python -m uvicorn backend.app:app --reload --env-file backend/.env
```

The server listens on localhost:8000. Visit http://localhost:8000/docs for
interactive API documentation. Configuration comes from environment variables;
the command above loads backend/.env. Relative DATABASE_PATH values resolve
from the repository root. Actual .env files are ignored by Git.

The database must already exist. If it does not, `python3 database/build_db.py`
builds it from committed data. That command replaces an existing database, so
do not run it merely to start the backend. The API opens SQLite read-only.

## Try a simple course lookup

```sh
curl 'http://localhost:8000/courses/001910?code=CS%20440&term=2268'
```

The course ID and code  identify a catalog listing; term identifies the requested semester. The JSON response contains status, course, term, prerequisites, and sections. Each section has instructors and meetings; each meeting has days. Database nulls remain null. Prerequisite text is returned without evaluating eligibility for now. Seats reflect the scraped snapshot, not live registration availability. Existing section status and class_status are retained, including closed or cancelled sections.

| HTTP status | Meaning and response |
|---|---|
| 200 | Lookup envelope with status ok or no_sections |
| 404 | Lookup envelope with status course_not_found or term_not_found |
| 422 | Invalid/missing inputs; FastAPI detail field describes validation errors |
| 503 | Database failure; detail contains a generic user-safe message |

Missing prerequisite records return null; empty fields do not establish that
there are no prerequisites. GET /health reports process liveness only.

## Structure and contribution conventions

- app.py: app factory and router registration.
- config.py and db.py: configuration and read-only connections.
- routes/: validate HTTP requests, call services, map results to HTTP responses.
- services/: reusable application logic; no FastAPI or OpenRouter dependencies.
- llm/: reserved for future model integration.
- course_lookup.py: compatibility entry point for the existing CLI and imports.

For a new feature, define its inputs and output first, implement a service,
add a router and register it in app.py, and test success and missing/error cases.
Use parameterized SQL. Close database connections within the request/service
that opens them. Do not share a global SQLite connection between requests.

Run the backend tests:

```sh
.venv/bin/python -m pytest tests/test_course_lookup.py tests/test_api.py
```

Tests create temporary databases from database/schema.sql and need no scraped
database or API credentials. For the full repository suite, also install the
root requirements.txt and requirements-dev.txt before running pytest.

