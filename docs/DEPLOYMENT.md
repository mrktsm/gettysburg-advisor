# Deployment, databases, and CI/CD

How the course advisor is configured, stored, and released: the databases and how to change their schemas, the environment variables and keys, what GitHub Actions runs, and how a merged change reaches production. For the day-to-day loop of branching, testing, and opening a PR, follow [DEVELOPMENT_CYCLE.md](DEVELOPMENT_CYCLE.md). For local setup, see [SETUP.md](SETUP.md).

## Overview

Production runs on a Reclaim server with Docker Compose (`compose.yaml`):

| Container | Built from | What it does |
|---|---|---|
| `backend` | `Dockerfile.backend` | Python 3.12 FastAPI app on port 8000. On start it runs `python -m database.init_user_db` (creates or migrates the user database), then starts the API. |
| `web` | `Dockerfile.frontend` | Builds the React app and serves it with Caddy on ports 80 and 443. Caddy gets the HTTPS certificate automatically and forwards `/api/*` to the backend (`Caddyfile`). |

The live site is `https://course-advising-chatbot.us.reclaim.cloud`. Changes merged into `main` are deployed automatically, but only if all CI checks pass and the `RECLAIM_DEPLOY_ENABLED` variable is `true` (see [CI/CD](#cicd)). The `database/` folder is mounted into the backend container as a volume, so student data survives redeploys.

## Databases

The app uses SQLite files in `database/`, plus Chroma vector stores for search. All locations come from environment variables (see [Environment variables](#environment-variables-and-secrets)); the defaults work.

| Store | Holds | In Git? | Create or update |
|---|---|---|---|
| `course_advising.db` | Course catalog: courses, sections, seats, instructors, prerequisites | Yes | `python3 database/build_db.py` |
| `requirements.db` | Major, minor, and Gettysburg Curriculum requirements | Yes | `python3 -m database.init_requirements_db` |
| `user_data.db` | Student intake answers, progress, and chat sessions | **No** (private data) | `python3 -m database.init_user_db` |
| `knowledge/vector-database/<domain>/chroma/` | Chroma search index | Yes | `python3 scripts/index_knowledge.py <domain>` |

Schemas are in `database/schema.sql`, `requirements_schema.sql`, and `user_schema.sql`. Table-by-table detail is in [`database/README.md`](../database/README.md). To rebuild the search index, follow [knowledge-base-management.md](knowledge-base-management.md).

### Setting up a database from scratch

On a fresh clone the catalog and requirements databases are already committed. Only the user database needs creating:

```sh
python3 -m database.init_user_db
```

It is safe to run again. It never drops an existing database. Do not run `build_db.py` just to start the server: it deletes and rebuilds the catalog.

### What a migration is, and how we do them

A **migration** is a change to the structure of a database that already contains data, such as adding a column or a table, without losing the rows already there. There is no migration tool (like Alembic) in this project. Each init script migrates its own database, and each migration is a small function that first checks whether the change is already applied.

| Database | How a schema change is applied |
|---|---|
| `course_advising.db` | No migration needed. It is rebuilt from the JSON in `data/` every time. Edit `schema.sql`, run `build_db.py`, and commit the new `.db` file. |
| `user_data.db` | `init_user_db.py` migrates it. Existing examples: `_migrate_chat_sessions` (adds `token` and `last_active_at`), `_migrate_intake_profiles_name` (adds `name`), and `_migrate_profile_courses` (adds a table). |
| `requirements.db` | `init_requirements_db.py` re-seeds missing rows from `requirement_seeds.json` and can reshape older tables (`_migrate_requirement_lines_schema`). |

To change the schema of `user_data.db`:

1. Add the column or table to `user_schema.sql`. This covers brand-new databases.
2. Add a `_migrate_...` function in `init_user_db.py` and call it from `_migrate()`. It should check `PRAGMA table_info(<table>)` and only run the `ALTER TABLE` if the column is missing. This covers existing databases, including production.
3. Add or update a test in `tests/` and run it against an older database.

The change reaches production automatically: the backend container runs `init_user_db` every time it starts.

`requirements.db` is different. The container does **not** run its init script, so a change reaches production only when the updated `database/requirements.db` file is committed. Run `python3 -m database.init_requirements_db` locally and commit the result.

### Refreshing course data

New semester data comes from the PeopleSoft scraper ([`scraper/README.md`](../scraper/README.md)). After scraping, run `python3 database/build_db.py`, then regenerate the course search index, and commit both. Review `git status` before staging; Chroma files change just from running the server.

## Environment variables and secrets

Real secrets are never committed. `.env` files, `.auth/`, and `user_data.db` are gitignored; only the blank `.env.example` templates are in Git. Production has its own `server/.env` that exists only on the server, and Docker Compose reads it.

**Backend** (`server/.env`, copied from `server/.env.example`):

| Variable | Meaning |
|---|---|
| `LLM_PROVIDER` | `openrouter` (default) or `gemini` |
| `OPENROUTER_API_KEY` | OpenRouter key. Required when using OpenRouter. Get the department key from the team. |
| `OPENROUTER_MODEL` | Chat model, e.g. `google/gemini-3.5-flash-lite` |
| `OPENROUTER_FALLBACK_MODELS` | Comma-separated backup models. Defaults to `openrouter/auto`; leave empty to disable. |
| `API_KEY`, `MODEL` | Only used when `LLM_PROVIDER=gemini` |
| `DATABASE_PATH`, `USER_DATABASE_PATH`, `REQUIREMENTS_DATABASE_PATH` | Database file locations (defaults under `database/`) |
| `SESSION_IDLE_MINUTES` | Minutes of inactivity before a session's data is deleted (default 120) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Optional. Used to email intake exports. If `SMTP_HOST` is empty, the feature reports "failed". |

**Frontend** (`client/.env.local`, copied from `client/.env.example`):

| Variable | Meaning |
|---|---|
| `VITE_API_URL` | `/api` connects to the backend. If unset, the UI shows canned replies. |
| `VITE_API_PROXY` | Where `npm run dev` forwards `/api` (default `http://localhost:8000`) |
| `VITE_SKIP_INTAKE` | Development only. `true` skips the privacy notice and intake form. |

The production frontend build sets `VITE_API_URL=/api` and `VITE_SKIP_INTAKE=false` in `Dockerfile.frontend`.

## CI/CD

The workflow is `.github/workflows/ci.yml` (named **build** in the Actions tab). It runs on every pull request into `main`, every push to `main`, and manual runs.

| Job | What it does |
|---|---|
| Frontend lint, tests, and build | Node 22: `npm ci`, ESLint, Vitest, then a production build |
| Python tests | Python 3.12: installs `requirements-dev.txt` and runs `pytest tests`. LLM and embedding calls are faked, so no keys are needed. |
| Build backend / frontend container | Builds both Docker images for `linux/amd64`. Nothing is published. |
| Deploy checked commit to Reclaim | Runs only on `main`, only after the jobs above pass, and only if `RECLAIM_DEPLOY_ENABLED` is `true`. For a manual run in GitHub Actions, tick the **deploy** box to deploy. |

Pull requests run the checks but never deploy and cannot read production secrets. A newer run on a PR cancels the older one; deploy runs are never interrupted.

### GitHub settings the deploy needs

Under **Settings → Secrets and variables → Actions**:

| Name | Type | Value |
|---|---|---|
| `RECLAIM_HOST` | Variable | SSH hostname from the Reclaim dashboard |
| `RECLAIM_PORT` | Variable | SSH port (defaults to 22) |
| `RECLAIM_USER` | Variable | Server account allowed to run Docker |
| `RECLAIM_PATH` | Variable | Absolute path of the repo on the server |
| `RECLAIM_DEPLOY_ENABLED` | Variable | `true` turns automatic deploys on |
| `RECLAIM_SSH_KEY` | Secret (`production` environment) | Private key GitHub uses to log in to the server |
| `RECLAIM_KNOWN_HOSTS` | Secret (`production` environment) | Verified SSH host key for the server |

Two different SSH keys are involved: one on the server (`~/.ssh/cs440_deploy`) lets it pull from GitHub, and the one stored in GitHub lets Actions log in to the server. Enabling CD from scratch is covered step by step in [`deploy/README.md`](../deploy/README.md).

## How a release works

1. A pull request is merged into `main`.
2. Actions re-runs the frontend, Python, and container jobs on the merged commit.
3. If all pass, the deploy job connects to Reclaim over SSH (`deploy/reclaim-ssh.sh`) and runs `deploy/deploy.sh <commit>`.
4. The script checks that the server is on `main` with no local edits, fast-forwards to the tested commit, and refuses to roll back or use a commit outside `origin/main`.
5. It runs `docker compose up -d --build`. On start, the backend migrates `user_data.db`.
6. It checks `https://course-advising-chatbot.us.reclaim.cloud/api/health`, retrying while the containers start. If this fails, the job fails.

**Manual deploy.** If automatic deploys are off, a maintainer can run the workflow from **Actions → Run workflow** and tick **deploy**. With SSH access to the server, run `./deploy/deploy.sh` from the repo root there. Do not do both at once.

**Rollback.** There is no automatic rollback. Revert the bad commit in a new pull request and let it deploy.

**Limits.**
- Images are built on the server, so each deploy briefly interrupts the site and needs free disk space.
- The health check only proves the API is up. It does not test model or search quality.
- Adding the workflow does not make checks required. Required checks come from branch protection in GitHub.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Every search fails after rebuilding an index | Restart the backend. It keeps the old index open. |
| UI shows canned replies | Set `VITE_API_URL=/api` in `client/.env.local`. |
| Deploy job was skipped | Check that the push was to `main` and `RECLAIM_DEPLOY_ENABLED` is `true`. |
| Deploy stops at "Uncommitted changes found" | Tracked files were edited on the server. Fix the checkout there, then re-run. |
| Deploy fails at the health check | On the server, run `docker compose ps` and `docker compose logs backend`. |
