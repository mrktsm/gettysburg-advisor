# CS440 course advisor

Senior capstone: an AI course-advising chatbot for Gettysburg College. A student asks about prerequisites, open sections, or next semester's schedule, and the assistant answers from real PeopleSoft course data.

## Layout

| Path | What it is |
|---|---|
| [`scraper/`](scraper/README.md) | Python scraper and validator for PeopleSoft course data |
| `data/` | What the scraper produces: per-term courses and sections, the full catalog, program requirements, validation reports |
| [`server/`](server/README.md) | FastAPI backend: chat streaming and the LLM's course tools |
| [`client/`](client/README.md) | React chat front end (Vite, TypeScript, Tailwind) |
| `database/` | SQLite schema and build scripts for the course and user databases |
| `tests/` | Tests for the scraper's parsing and the server, pinned to real catalog quirks |

## How the pieces fit

```
client/  ──POST /chat──▶  server/  ──reads──▶  database/  ◀──built from──  data/
 React                    Python + LLM with tools          SQLite              JSON
```

The client talks to the server over a documented streaming contract: see [Connecting the backend](client/README.md#connecting-the-backend). With `VITE_API_URL` unset it answers with canned replies instead, so the UI runs on its own.

**Next step:** more tools for the LLM (`search_courses`, program requirements) and a markdown renderer in the client.

## Quick start

**Client** (no backend needed):

```sh
cd client && npm install && npm run dev      # http://localhost:3000
```

**Scraper** (needs a Gettysburg login):

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv/bin/python -m scraper.auth             # log in once, in the browser window it opens
.venv/bin/python -m scraper.scrape --term 2268 --subject CS
```

The data is already committed, so you only need the scraper to refresh it. Full instructions, the data schema, and the known limitations are in [`scraper/README.md`](scraper/README.md).

## A note on credentials

`scraper.auth` saves your PeopleSoft session to `.auth/`, which is gitignored and must never be shared — it is equivalent to your login. Everyone runs `scraper.auth` with their own account. The committed data contains no student-specific information: only courses, sections, seats, and instructor names, the same things Browse Classes shows any student.

## Server development

The server exposes chat streaming and course lookup, and the LLM reaches the database through its tools. See [setup and contribution instructions](server/README.md).
