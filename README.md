# Gettysburg College Course Advisor

[![CI](https://github.com/mrktsm/cs440/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mrktsm/cs440/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

![Planning a semester with the advisor: it fills the week, saves a backup, and shows each step it took](docs/images/planner.jpg)

<table>
  <tr>
    <td><img src="docs/images/recommendations.jpg" alt="Course recommendations for a CS major" /></td>
    <td><img src="docs/images/course-card.jpg" alt="Course details with prerequisites, requirements, and sections" /></td>
  </tr>
</table>

CS440 senior capstone at Gettysburg College. An AI course-advising chatbot for incoming and current students: explore the catalog, understand major and minor requirements across degree programs, and leave an advising session with a concrete course plan to take to a real advisor.

The app is a React chat UI backed by FastAPI. Course and section knowledge comes from a SQLite catalog built from PeopleSoft data. Major, minor, and graduation requirement text is answered with **retrieval-augmented generation (RAG)**: official pages are turned into passages, embedded with Nomic, stored in Chroma, and retrieved when the model needs policy text.

## How it works

```
Student question
      │
      ▼
 FastAPI chat  ──tools──▶  SQLite catalog     (courses, sections, seats, prerequisites)
      │                    Chroma + Nomic RAG  (majors, minors, graduation requirements)
      ▼
 Streaming reply + course cards
```

**Structured lookup.** Tools like `lookup_course`, `lookup_term`, `search_courses`, and `show_courses` read `database/course_advising.db`. Titles, times, instructors, and seats come from the database — not from the model inventing them.

**RAG for requirements.** Program pages, course descriptions, and curriculum text are prepared under `knowledge/`, embedded with **Nomic** (`nomic-embed-text-v1.5`, local), and indexed in **Chroma** (one collection per domain). The chat tool `search_knowledge` embeds the question once, searches all three stores, merges by distance, and the model answers from that evidence.

**LLM.** Chat runs through OpenRouter or direct Gemini. The model chooses tools from the system prompt (SQLite for seats/sections; `search_knowledge` for requirements and course meaning; both when needed). Prompt routing is best-effort — unit tests check the contract wording, not live model behavior. The server runs tools and streams the reply.

## Getting Started

### Prerequisites

- **Python 3.10+**
- **Node.js** (LTS recommended) and **npm**
- **Git**
- An **OpenRouter** API key, or a **Gemini** API key

### Installing

#### 1. Clone the repository and open the project directory

```sh
git clone https://github.com/mrktsm/cs440.git
cd cs440
```

#### 2. Create a Python virtual environment and install packages

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
# or, for tests too:
.venv/bin/python -m pip install -r requirements-dev.txt
```

`requirements.txt` installs everything needed to run the app (backend, RAG, scraper).
`requirements-dev.txt` adds pytest for running tests.

#### 3. Add your LLM key

```sh
cp server/.env.example server/.env
```

Open `server/.env` and paste your key. The example defaults to OpenRouter:

```
LLM_PROVIDER=openrouter
OPENROUTER_API_KEY=your-key-here
OPENROUTER_MODEL=google/gemini-3.5-flash-lite
```

For direct Gemini instead, set `LLM_PROVIDER=gemini`, `API_KEY`, and `MODEL`.

The course database is already in the repo at `database/course_advising.db`. You do not need to build it to start.

#### 4. Build the RAG index

```sh
python3 scripts/prepare_program_knowledge.py
python3 scripts/prepare_course_knowledge.py
python3 scripts/prepare_checksheet_knowledge.py
python3 scripts/index_knowledge.py programs
python3 scripts/index_knowledge.py courses
python3 scripts/index_knowledge.py general-curriculum
```

That prepares passages from the College website and catalog, embeds them with Nomic, and loads them into Chroma under `knowledge/vector-database/<domain>/chroma/`. No API key is needed. Chat searches all three: `programs` for major and minor requirements, `courses` for what a course is about, and `general-curriculum` for the Gettysburg Curriculum. Skip one and questions about it come back with unrelated passages. Prepared passages and Chroma stores under `knowledge/` are gitignored; regenerate them after a clone.

Stop the backend before rebuilding an index, and start it again afterward. A running server keeps the old index open, and every search fails until it restarts.

### Running the backend

From the repository root:

```sh
.venv/bin/python -m uvicorn server.app:app --reload --env-file server/.env
```

The API listens on [http://localhost:8000](http://localhost:8000). Docs are at [http://localhost:8000/docs](http://localhost:8000/docs).

### Running the frontend

In a **second** terminal, still from the repository root:

```sh
cp client/.env.example client/.env.local
cd client
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Copying the example sets `VITE_API_URL=/api`, so Vite proxies chat requests to the backend. Keep both servers running.

### Optional: UI only

To work on the front end without a backend, skip `client/.env.local` (or leave `VITE_API_URL` unset):

```sh
cd client
npm install
npm run dev
```

The UI replies with canned text until you point it at the server.

## Using the app

- Ask about a course, for example “Tell me about CS 216 in Fall 2026”
- Ask about seats, sections, or prerequisites for any subject
- Ask the bot to find courses or show course cards
- Ask about major and minor requirements for any degree program
- Ask about graduation and Gettysburg Curriculum requirements
- The assistant retrieves requirement passages with RAG when those questions need policy text

## Repo layout

| Path | What it is |
|---|---|
| [`client/`](client/README.md) | React chat front end (Vite, TypeScript, Tailwind) |
| [`server/`](server/README.md) | FastAPI backend: chat streaming and LLM tools |
| [`database/`](database/README.md) | SQLite schema and the committed course catalog |
| `data/` | Scraped course and section JSON used to build the catalog |
| [`knowledge/`](knowledge/README.md) | Requirement passages, Nomic embeddings, and Chroma RAG |
| `scripts/` | Knowledge prepare, embed, and Chroma index scripts |
| [`deploy/`](deploy/README.md) | Reclaim production deploy script |
| [`scraper/`](scraper/README.md) | PeopleSoft scraper (only needed to refresh data) |
| `tests/` | Backend, scraper, and knowledge tests |
| `docs/` | Product requirements, architecture, and design notes |

## Credentials

Keep `server/.env` and any PeopleSoft session under `.auth/` on your machine. Both are gitignored. The committed course data has no student-private information — only courses, sections, seats, and instructor names.

To refresh the catalog from PeopleSoft, see [`scraper/README.md`](scraper/README.md), then rebuild with `python3 database/build_db.py`.

## Built with

- **React**, **Vite**, **TypeScript**, **Tailwind CSS** — chat UI
- **FastAPI**, **Python 3.10+** — API and tool loop
- **SQLite** — course catalog
- **Nomic** (`nomic-embed-text-v1.5`) — local embeddings for RAG
- **ChromaDB** — vector store for requirement passages
- **OpenRouter** or **Gemini** — chat model

## Authors

CS440 capstone team:

- Soikat Saha
- Marko Tsymbaliuk
- Sunny Ho
- Kris Nguyen
- Onil Morshed

## Acknowledgments

- **Professor Ivaylo Ilinkin** — course instructor and project advisor
- **Carmine Biancamano** — project liaison

## More detail

- Backend setup, chat tools, and API notes: [`server/README.md`](server/README.md)
- Front-end structure and the streaming contract: [`client/README.md`](client/README.md)
- Knowledge passages, Nomic, and Chroma: [`knowledge/README.md`](knowledge/README.md)
- Catalog and user databases: [`database/README.md`](database/README.md)
- Scraping PeopleSoft: [`scraper/README.md`](scraper/README.md)
- Product and architecture: [`docs/PRD.md`](docs/PRD.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

## License

[MIT](LICENSE) © 2026 Marko Tsymbaliuk, Kris Nguyen, Onil Morshed, Sunny Ho, and Soikat Saha.

Gettysburg College's name, logo, campus photographs, and course data belong to the college and aren't covered by the license.
