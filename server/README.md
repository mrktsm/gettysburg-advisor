# Shared backend

Python 3.10+ and FastAPI. No OpenRouter required for course lookup.

## Setup and run

Run these commands from the repository root:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
cp server/.env.example server/.env
.venv/bin/python -m uvicorn server.app:app --reload --env-file server/.env
```

Prefer the root `requirements-dev.txt` so the same venv also has knowledge/RAG and scraper packages. For a server-only install, `server/requirements-dev.txt` still works.

The server listens on localhost:8000. Visit http://localhost:8000/docs for
interactive API documentation. Configuration comes from environment variables;
the command above loads server/.env. Relative DATABASE_PATH values resolve
from the repository root. Actual .env files are ignored by Git.

The database must already exist. If it does not, `python3 database/build_db.py`
builds it from committed data. That command replaces an existing database, so
do not run it merely to start the server. The API opens SQLite read-only.

## Try a simple course lookup

```sh
curl 'http://localhost:8000/courses?code=CS%20440&term=2268'
```

Supply a human-readable course code (`code`) and a term; no `course_id` is needed.
The term selects the semester for sections. The service resolves internal
PeopleSoft IDs and returns **all exact-code matches**, ordered by course ID.
Case and repeated input whitespace are normalized (e.g. ` cs   440 ` → `CS 440`).
This is not a prefix or fuzzy search. If a code matches multiple listings,
show their titles and IDs so the student can choose; do not silently pick the first.

The response contains `status`, normalized `code`, `term`, and a `matches` list.
Every match contains `course` (including course_id and code), `prerequisites`,
`sections`, and its own `status` (`ok` or `no_sections`). Instructors and meetings
remain nested under their section. Listings with no sections remain in the list.
The top-level status is `ok` if any match has sections, otherwise `no_sections`.
Unknown terms are checked first; unknown terms/codes return an empty matches list.
Database nulls remain null; prerequisite text does not establish eligibility.
Seats reflect scraped data rather than live availability. Closed/cancelled
sections retain their original status fields.

CLI equivalent:

```sh
.venv/bin/python -m server.course_lookup "CS 440" 2268
```

This replaces the earlier ID-based endpoint and CLI arguments. Python callers
now use `get_course_details(code, term)` and consume `result["matches"]`.

| HTTP status | Meaning and response |
|---|---|
| 200 | Lookup envelope with status ok or no_sections |
| 404 | Lookup envelope with status course_not_found or term_not_found |
| 422 | Invalid/missing inputs; FastAPI detail field describes validation errors |
| 503 | Database failure; detail contains a generic user-safe message |

Missing prerequisite records return null; empty fields do not establish that
there are no prerequisites. GET /health reports process liveness only.

## Chat endpoint

`POST /chat` accepts the conversation history:

```json
{"messages": [{"role": "user", "content": "Tell me about CS 440"}]}
```

Messages use `user` or `assistant` roles, and the last message must be from the
user. Send 1–50 messages, each with nonblank content of at most 16,000 characters;
the conversation is limited to 64,000 characters. Invalid requests return 422.

A user message may carry the course the student had open when asking, as
`"about": {"code": "CS 216", "title": "Data Structures and Algorithms", "term": "Fall 2026"}`.
The model reads it as a short note before the message, so "is it hard?" means that course.

Replies stream as `application/x-ndjson`, one JSON event per line:

```json
{"type": "text", "text": "Hello"}
{"type": "tool", "name": "search_courses", "arguments": {"term": "2268", "subject": "CS"}}
{"type": "courses", "courses": [{"code": "CS 216", "title": "Data Structures and Algorithms", "...": "..."}]}
{"type": "error", "message": "Unable to generate a reply. Please try again."}
```

A `tool` event arrives before each tool call runs. A `courses` event carries
the course list cards the client renders under the reply.

The client may also send a `planner` snapshot containing `revision`, `entries`
(`{course, section, slot}`), `term`, and `open`. The advisor can use `get_plan`,
`add_to_plan`, `move_in_plan`, `remove_from_plan`, `choose_plan_section`,
`show_plan`, `hide_plan`, and `show_plan_course`. New courses come from the catalog;
existing courses and sections must be identified by the current snapshot. Course
card IDs include the term so the same course can be planned in different semesters.

Successful edits stream a `planner` event with `baseRevision`, the updated
`planner` snapshot, a student-facing `message`, and an optional `focusId` for
opening course details. The client applies it only if its revision still matches,
then records course edits in chat. View-only actions use `announce: false` so
opening or closing the panel doesn't add a redundant receipt. Stopped or stale streams cannot apply late
edits. Updates already applied before Stop remain in the plan. Both provider loops
share a request-local working copy so successive tool calls see earlier edits.
No plan is stored on the server, and a planner edit never registers a student.

An error after streaming starts is an error event within the HTTP 200 response.
Provider details are logged on the server. Set `LLM_PROVIDER=openrouter`,
`OPENROUTER_API_KEY`, and `OPENROUTER_MODEL=google/gemini-3.5-flash-lite` in
`server/.env` to use the department key through OpenRouter. To try another
model, change `OPENROUTER_MODEL` to its OpenRouter model ID and restart the
server. Choose a model that supports tool calling; see the
[OpenRouter model list](https://openrouter.ai/models?supported_parameters=tools).
For direct Gemini, set `LLM_PROVIDER=gemini`, `API_KEY`, and `MODEL` instead.
If `LLM_PROVIDER` is omitted, the existing direct Gemini configuration still works.
Both providers can call
`lookup_course(code, term)` to answer from the configured database. Say
"Look up CS 440 in Fall 2026"; `lookup_term(query)` resolves the semester
from stored term names before course lookup. Case, commas, and extra spaces
are ignored. Partial names return all matches for clarification; missing terms
are reported as unavailable. The course endpoint and CLI still accept term IDs.
Multiple matches are returned for clarification.

To recommend courses, the model builds a list and then shows it.
`search_courses(term, subject?, query?, curriculum?, level?)` finds courses
with sections that term (at least one filter; up to 20 results, with open seats
and Gettysburg Curriculum tags). `show_courses(term, courses)` takes up to eight
`{code, reason, tag?}` picks and streams them to the client as a `courses`
event. Every fact on a card comes from the database; the model supplies only
the reason and the tag (Major, Minor, Gen ed, or Elective), and Gen ed is
dropped for a course without a curriculum tag. The model is told which courses
were shown, missing, or untagged, not the card contents. Tool calls are limited
to eight per request. Conversation history is supplied by the client
and is not saved on the server.

## Summary endpoint

`POST /summary` turns the conversation into a handoff note a student can show
their academic advisor. It takes the same body as `/chat`, except the last
message may be from the assistant, and returns JSON (not a stream). Nothing is
stored on the server; the client sends the history it holds.

A chat needs at least 2 student messages and 2 assistant replies. A shorter one
returns 422 with `"Chat a bit more before summarizing."`, and the model is not
called. The client's Summarize button uses the same threshold. Other errors:
503 when the database fails, 502 when the model fails or returns something
unusable; provider details are logged, not returned.

The model has no tools. It only reads the transcript and returns what was said;
the server then checks the course codes against the database.

```json
{
  "generated_at": "2026-10-27",
  "overview": "What the student wanted from the chat.",
  "student_reported": {"majors": [], "minors": [], "completed_courses": [], "interests": [], "notes": []},
  "completed_not_matched": ["Completed courses that are not catalog codes"],
  "courses": [{"code": "CS 371", "title": "...", "term": "Fall 2026", "offered_that_term": true,
               "prerequisites": "...", "status": "planning", "why": "..."}],
  "courses_not_in_catalog": ["CS 999"],
  "topics": [{"title": "Study abroad", "summary": "...", "source": "student"}],
  "open_questions": ["When will CS 301 next be offered?"],
  "notes": ["Fixed disclaimers added by the server"]
}
```

- Model-written: `overview`, `student_reported`, each course's `status` and `why`,
  `topics`, and `open_questions`. These are what the chat said, not verified facts.
  `status` is `planning`, `considering`, `ruled_out`, `completed`, or `mentioned`;
  a topic's `source` is `student`, `assistant`, or `both`.
- From the database: a course's `title`, `prerequisites`, and `offered_that_term`.
  `offered_that_term` is null when the course named no resolvable term, and a code
  the catalog does not list moves to `courses_not_in_catalog`.
- `completed_not_matched` flags completed courses the student listed that are not
  catalog codes, so the advisor can check them.

Temporary, while the feature is under review: each summary is also written to
`logs/summaries/summary-<timestamp>.json` (gitignored) so the output can be
inspected. Set `SUMMARY_SAVE_JSON=0` to turn it off, or `SUMMARY_DUMP_DIR` to
change the folder. It uses the same provider settings as chat.

## Connect the frontend

Configure the provider in `server/.env` as described above, then start the backend from the
repository root:

```sh
.venv/bin/python -m uvicorn server.app:app --reload --env-file server/.env
```

In another terminal (Node.js/npm required):

```sh
cp client/.env.example client/.env.local # Skip if the file already exists.
cd client
npm install
npm run dev
```

Open the URL printed by Vite. It proxies `/api/chat` to backend `/chat`.
Keep both servers running. If using another backend port, update
`VITE_API_PROXY` and restart Vite. Keep API keys in `server/.env` only.

## Structure and contribution conventions

- app.py: app factory and router registration.
- config.py and db.py: configuration and read-only connections.
- routes/: validate HTTP requests, call services, map results to HTTP responses.
- services/: reusable application logic; no FastAPI or OpenRouter dependencies.
- llm/: provider selection, shared prompt, Gemini and OpenRouter adapters.
- course_lookup.py: entry point for the code-based CLI and service imports.

For a new feature, define its inputs and output first, implement a service,
add a router and register it in app.py, and test success and missing/error cases.
Use parameterized SQL. Close database connections within the request/service
that opens them. Do not share a global SQLite connection between requests.

Run the backend tests:

```sh
.venv/bin/python -m pytest tests/test_course_lookup.py tests/test_api.py tests/test_chat.py tests/test_tools.py tests/test_course_list_services.py tests/test_course_list_tools.py tests/test_summary.py
```

Tests create temporary databases from database/schema.sql and need no scraped
database or API credentials. A root `requirements-dev.txt` install already covers
the full repository test suite.
