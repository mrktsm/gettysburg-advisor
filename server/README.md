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
the submitted messages are limited to 64,000 characters. Invalid requests return 422.

For retained tool history, also send `conversation_id` (the first user message's
random ID). After a successful reply, the stream ends with a checkpoint event:

```json
{"type": "context", "context_id": "a-server-generated-UUID"}
```

On the next question, send the same `conversation_id`, that `context_id`, and
only the messages after that reply. Native Gemini/OpenRouter history, including
calls, results, source URLs, retrieval timestamps, and signatures, stays on the
server. Retained evidence can answer follow-ups without repeating retrieval;
the model still chooses whether more evidence or refreshed availability is needed.

Checkpoints are immutable. Retry uses the checkpoint before the reply being
replaced. Failed/stopped streams do not provide a new checkpoint, so partial
tool exchanges are not replayed. Stopped questions and partial replies remain
visible but are excluded from later model requests and summaries. A new question
continues from the previous completed checkpoint; retry reactivates the stopped
question.

Conversation history lives only in server memory; no conversation database or
files are created. Each checkpoint retains up to 12 complete turns and
256,000 bytes, evicting oldest whole turns. An oversized single turn receives no
checkpoint. The store retains up to 500 checkpoints, expiring them after 24 hours;
cleanup runs on store access. Model/provider or system-prompt changes invalidate
old checkpoints. Unknown, expired, or mismatched contexts return HTTP 409 before
streaming; the frontend retries once with bounded visible history. That fallback
contains no previous tool evidence, so fresh retrieval may be necessary. HTTP 410
remains reserved for anonymous-session expiration and does not trigger this retry.

Checkpoint IDs act as opaque bearer capabilities; the browser never supplies
native tool messages. The browser retains visible messages, course cards, checkpoint IDs, and plan choices
in tab-scoped `sessionStorage`, so a refresh resumes the conversation screen.
Reloading mid-reply restores that turn as interrupted; it never automatically
resends the question or accepts a partial checkpoint. Server restarts clear all checkpoints. Each server process has its own memory store;
requests routed to another worker fall back to visible history. INFO
logs include retained turn count, tool-call count, time to first text/course
response, total duration, and failure status, without logging student content.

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
If the selected model is retired or unavailable, the server defaults to
`openrouter/auto`, letting OpenRouter choose a replacement through the same
endpoint and API key. No second API integration or manually chosen backup is
required. Set `OPENROUTER_FALLBACK_MODELS` to comma-separated model IDs to
override this default, or set it to an empty string to disable fallbacks.
Auto routing is billed at the selected model's price. Choose explicit backups
when fixed model selection or pricing is needed. Restart after changing the
configuration. Retired/missing models, rate limits, temporary server errors, and
connection failures can advance to the next backup before a response starts.
Authentication and billing errors fail immediately. A partially streamed response
is never restarted. Retries occur inside the current model request, so completed
tools are not executed again. On a model switch, previous tool calls/results are
carried as ordinary text and model-specific reasoning signatures are omitted.
The selected backup route persists in conversation checkpoints; changing the
configured model list invalidates those checkpoints. Auto routing can switch
models between requests, so its tool history is always carried as ordinary text.
Checkpoints and server logs record the actual response model when supplied by
OpenRouter. If every candidate fails, chat emits the existing error event.

OpenRouter documents a normalized request/response schema across models and
providers, rather than identical capabilities or permanent model availability.
All requests use `POST /api/v1/chat/completions`, the same `messages` and `tools`
schema, and streaming responses. `provider.require_parameters=true` restricts
routing to endpoints supporting the supplied parameters, including tools.
Model context limits, pricing, reasoning signatures, and tool behavior still
vary. OpenRouter also supports a native `models` fallback array; this application
selects candidates itself so it can adapt history before switching models and
avoid replaying completed tools.
See the [API contract](https://openrouter.ai/docs/api_reference/overview),
[parameter requirements](https://openrouter.ai/docs/guides/routing/provider-selection#requiring-providers-to-support-all-parameters),
[Auto Router](https://openrouter.ai/docs/guides/routing/routers/auto-router), and
[model fallbacks](https://openrouter.ai/docs/guides/routing/model-fallbacks).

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
.venv/bin/python -m pytest tests/test_course_lookup.py tests/test_api.py tests/test_chat.py tests/test_tools.py tests/test_course_list_services.py tests/test_course_list_tools.py
```

Tests create temporary databases from database/schema.sql and need no scraped
database or API credentials. A root `requirements-dev.txt` install already covers
the full repository test suite.

## Refresh retention and session cleanup

The frontend saves versioned conversation and course-plan snapshots scoped to the
anonymous session token in browser-tab `sessionStorage`; it does not use
`localStorage` or add backend transcript tables. This includes course cards,
completed checkpoint IDs, selected plan sections, week/alternative assignments,
and applied plan-event IDs so removed courses stay removed after refresh.
Mock and preview modes do not read or write real-session snapshots.

The app clears saved conversation/plan state, the token, notice acknowledgment,
and remembered export-email username when it detects an expired or replaced
session. Browser session restore may retain tab storage after closing/reopening
a tab, so closing a tab is not a guaranteed deletion action.

`DELETE /sessions` remains available as a programmatic cleanup endpoint using
`X-Session-Id`; the UI does not expose an End session button. It deletes the
temporary session/student/profile rows, is idempotent for an already-deleted
token, and rejects a missing token. Existing idle expiration also deletes
backend temporary profile/session data.

Expired server checkpoints still use the existing HTTP 409 fallback to bounded
visible history. Server-native tool context remains temporary in-memory state
with its existing expiration; this change does not add transcript persistence.
Malformed, older-version, wrong-session, or oversized stored data is discarded.
New chat saves enforce the same limits as reads (500 messages and 2,000,000
serialized characters per snapshot), trimming complete older turns as needed.
Quota errors retry smaller snapshots while keeping the latest completed
checkpoint and active turn. The stable conversation ID is saved separately
from the retained messages. The live message list is not trimmed.

Plans are saved whole (up to 200 entries and the same serialized-size limit),
including selected sections and applied-event markers. If a write cannot
succeed, the last usable snapshot is preserved and a persistent UI notice
warns that refresh may lose recent changes. A local retry action does not
invoke the model. Shortened chat saves have a separate recent-history notice;
storage failures do not prevent continued use of the current page.
