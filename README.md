# Gettysburg Advisor

[![build](https://github.com/mrktsm/gettysburg-advisor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mrktsm/gettysburg-advisor/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

An AI course advisor that helps Gettysburg College students find courses and plan their semester, developed by Marko Tsymbaliuk, Kris Nguyen, Onil Morshed, Sunny Ho, and Soikat Saha as our CS440 senior capstone.

![The advisor recommending courses, adding them to a student's plan, and showing each step it took](docs/images/planner.jpg)

## What it does

- Recommends courses based on your major, minor, and what you've already taken
- Builds your week in a planner, saves backups, and catches time conflicts
- Shows your progress toward your major, minor, and the Gettysburg Curriculum
- Answers with real catalog data: sections, seats, times, and prerequisites

## Quick start

You'll need Python 3.10+, Node.js, and an OpenRouter or Gemini API key.

```sh
git clone https://github.com/mrktsm/gettysburg-advisor.git && cd gettysburg-advisor
python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt
cp server/.env.example server/.env   # add your API key
.venv/bin/python -m uvicorn server.app:app --reload --env-file server/.env
```

In a second terminal:

```sh
cp client/.env.example client/.env.local
cd client && npm install && npm run dev
```

Open [localhost:3000](http://localhost:3000). Requirement questions also need the knowledge index; see [docs/SETUP.md](docs/SETUP.md) for that, plus how it works, the repo layout, and deployment.

If the configured OpenRouter model is unavailable, chat retries through
`openrouter/auto` using the same API key. Set `OPENROUTER_FALLBACK_MODELS` in
`server/.env` to override the backup models or set it to an empty string to
disable fallbacks. See [the server guide](server/README.md) for details.

## Built with

React, TypeScript, and Tailwind on the front end; FastAPI, SQLite, ChromaDB, and Nomic embeddings on the back end; OpenRouter or Gemini for the model.

## Authors

Marko Tsymbaliuk, Kris Nguyen, Onil Morshed, Sunny Ho, and Soikat Saha, with thanks to Professor Ivaylo Ilinkin (course instructor and project advisor) and Carmine Biancamano (project liaison).

## License

[MIT](LICENSE). Gettysburg College's name, logo, campus photographs, and course data belong to the college and aren't covered by the license.
