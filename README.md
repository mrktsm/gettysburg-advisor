# CS440 course advisor

Senior capstone: an AI course-advising chatbot for Gettysburg College. A student asks about prerequisites, open sections, or next semester's schedule, and the assistant answers from real PeopleSoft course data.

## Layout

| Path | What it is |
|---|---|
| [`scraper/`](scraper/README.md) | Python scraper and validator for PeopleSoft course data |
| `data/` | What the scraper produces: per-term courses and sections, the full catalog, program requirements, validation reports |
| [`client/`](client/README.md) | React chat front end (Vite, TypeScript, Tailwind) |
| `tests/` | Tests for the scraper's parsing, pinned to real catalog quirks |

## How the pieces fit

```
client/  ──POST /chat──▶  backend (not built yet)  ──reads──▶  data/
 React                    Python + LLM with tools               JSON
```

The client already speaks a documented streaming contract, so the backend can be dropped in without touching the UI: see [Connecting the backend](client/README.md#connecting-the-backend). Until then the client answers with canned replies, so it runs on its own.

**Next step:** load `data/` into SQLite and expose it to the LLM as tools (`get_course`, `get_sections`, `get_prerequisites`, `search_courses`).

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

## Backend development

The local FastAPI backend now exposes course lookup. See [backend setup and contribution instructions](backend/README.md). Chat streaming and LLM integration are not implemented yet.
