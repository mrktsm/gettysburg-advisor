# Development cycle

The full loop the team used: clone the repo, set up an editor, make changes, test it, open a PR, get it reviewed and merged, and understand how it actually reaches production. If you're a sophomore or junior picking this project up for the first time, this is the one doc to follow start to finish — it links out to [SETUP.md](SETUP.md) for the deeper "how it works" architecture and to [`deploy/README.md`](../deploy/README.md) for deployment internals, rather than repeating them.

## 1. Clone the repository

```sh
git clone https://github.com/mrktsm/gettysburg-advisor.git
cd gettysburg-advisor
```

There's no submodule or monorepo tooling to configure. `client/` (frontend) and `server/` (backend) both live in this one repo and are developed together.

## 2. Set up your editor (IDE integration)

This is your choice of IDE — nothing here requires a specific one, just an editor with TypeScript and Python language support. The examples below use **VS Code** since it's a common, free choice, but the same setup (lint-on-type, type checking, pointing at the project's virtualenv) applies in any editor you prefer. There's no committed `.vscode/` workspace config in this repo, so set these up yourself the first time:

- **TypeScript/React side** (`client/`): install the **ESLint** extension. It shows the same lint errors inline, as you type, that `npm run lint` would otherwise only catch later in CI. Type errors need no extra extension for this — VS Code already reads `client/tsconfig*.json` on its own and shows those automatically.
- **Python side** (`server/`, `scripts/`, `tests/`): install the **Python** extension (Microsoft) and point it at the project's virtualenv (`.venv/bin/python` — see step 3) via **Python: Select Interpreter**, so imports resolve and you're not accidentally using your system Python.
- **Tailwind CSS IntelliSense** is optional but genuinely useful here — the frontend is Tailwind-utility-class-heavy throughout `client/src`.

However you set this up, the goal is simple: TypeScript errors, ESLint warnings, and Python import errors should all be visible to you *before* you run the commands in step 5 — CI will catch everything your editor doesn't, but catching it locally first is much faster.

## 3. Set up the project locally

Full details (including the RAG/knowledge index, which this skips for brevity) are in [SETUP.md](SETUP.md#setup). The short version:

```sh
# Backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
cp server/.env.example server/.env
# paste an OpenRouter or Gemini key into server/.env

# Frontend
cp client/.env.example client/.env.local
cd client && npm install
```

Run both dev servers in separate terminals whenever you're working on a change:

```sh
# terminal 1, from the repo root
.venv/bin/python -m uvicorn server.app:app --reload --env-file server/.env

# terminal 2, from client/
npm run dev
```

The backend listens on `localhost:8000` (its own port can collide with other local services — if so, add `--port <anything>` and point `VITE_API_PROXY` in `client/.env.local` at the same port); the frontend prints its own URL (usually `localhost:3000`).

## 4. Make a change

1. **Branch off `main`**, named for whose work it is and what it's for — the team used patterns like `<name>-feature/<topic>` (e.g. `alice-feature/degree-progress-panel`) or `<name>/<topic>` (e.g. `bob/bug-fixes`) for personal work. Pick whichever pattern fits; consistency matters more than the exact format.

   ```sh
   git checkout main
   git pull
   git checkout -b your-name/short-description
   ```

2. **Write the change.** Frontend code lives in `client/src/`, backend in `server/`. If you're touching a UI component, run the frontend dev server (step 3) and actually click through the change in the browser — passing tests confirm correctness, not that a feature looks or feels right.

3. **Commit as you go**, with messages that explain *why*, not just *what*:

   ```sh
   git add <files>
   git commit -m "Short, specific summary of the change and its reason"
   ```

   Avoid `git add -A`/`git add .` without checking `git status` first — this repo's `knowledge/vector-database/` Chroma files regenerate locally just from running the server, and show up as "modified" constantly. They're not something you want to commit alongside a real code change; review `git status` before staging broadly.

## 5. Test it before you push

Run these from the repository root unless noted otherwise — they're the same commands CI runs, so passing them locally means CI almost certainly will too:

| Check | Command | Where |
|---|---|---|
| Frontend lint | `npm run lint` | `client/` |
| Frontend type check | `npm run typecheck` (`tsc -b`) | `client/` |
| Frontend tests | `npm test` | `client/` |
| Frontend production build | `npm run build` | `client/` |
| Backend tests | `.venv/bin/python -m pytest tests -q` | repo root |

One real pitfall worth calling out: **`npx tsc --noEmit` silently checks nothing in this repo.** The root `tsconfig.json` here is a references-only shell with no files of its own; the actual typecheck needs build mode, which is exactly what `npm run typecheck` (`tsc -b`) already wraps for you. Don't invoke `tsc --noEmit` directly and assume a clean, empty result means "no errors" — it means "nothing was checked."

## 6. Open a pull request

Push your branch and open a PR against `main` on GitHub:

```sh
git push -u origin your-name/short-description
```

Then use the GitHub UI (or `gh pr create`) to open the PR. Every PR against `main` automatically runs `.github/workflows/ci.yml`, which is the real gate before anything merges:

- **Frontend** — `npm ci`, lint, test, and a production build with the real API/intake configuration.
- **Python** — the entire `tests/` suite (provider and embedding calls are mocked here, so no API keys are needed in CI).
- **Containers** — both `Dockerfile.backend` and `Dockerfile.frontend` are built for `linux/amd64`, matching production, to catch a container-only build failure before it reaches main.

A failing check blocks the merge button if branch protection is configured for it (ask whoever administers the repo if you're not sure branch protection is set up with these checks required). Fix the failure, push again — the same branch's PR re-runs automatically.

## 7. Review the PR

CI green is not the same as ready to merge — CI catches regressions, not whether the change is the right one. Every PR needs at least one teammate's review before it merges, whether you're the reviewer or the author:

**As the reviewer:**
- Read the diff first. For anything non-trivial, pull the branch locally and actually run it (`git fetch origin && git checkout their-branch`) rather than reviewing on GitHub's diff view alone — the same way you'd test your own change in step 5.
- Leave comments on specific lines, not just a general "looks good" — point at what concerns you and why.
- Approve once you're satisfied, or request changes with what's blocking it.

**As the author, responding to review:**
- Push follow-up commits addressing the feedback — don't force-push over the history a reviewer already commented on; it makes their comments hard to re-check against the new diff.
- Reply to each comment (even just "done" or "fixed in <commit>"), so nothing silently falls through.
- Re-request review once you've addressed everything, rather than assuming the reviewer will notice the new commits.

A PR is ready to merge only when **both** are true: CI is green, and a teammate has actually approved it.

## 8. Merge, and understand what happens next

Once approved and green, merge the PR (a normal merge or squash, team's call — this repo doesn't enforce one). That's where this team's **continuous deployment** picks up, defined in that same `ci.yml`:

- **On every push to `main`** (which a merged PR is), the same frontend/Python/container checks run again against the merged result.
- **If all of them pass, and `RECLAIM_DEPLOY_ENABLED` is set to `true`** in the repo's Actions variables, a `deploy` job runs automatically: it SSHes into the production host (Reclaim), fetches that exact commit, and runs `docker compose up -d --build`, then checks `/api/health` through Caddy to confirm the new containers actually came up.
- If `RECLAIM_DEPLOY_ENABLED` is **not** set (or you want to deploy a specific commit without waiting for the next push), a maintainer can trigger it manually from **Actions → build → Run workflow**, checking the **deploy** box — or, with SSH access to the production host directly, run `./deploy/deploy.sh` from the repo root there.

The deploy step refuses anything that isn't an ancestor of `origin/main`, won't move production backward to an older commit, and never runs two deploys concurrently — see [`deploy/README.md`](../deploy/README.md) if you need to actually administer production (SSH keys, Reclaim environment variables, enabling CD from scratch), which is deliberately kept separate from this guide since it's ops work, not day-to-day development.

## Summary: the whole loop

```
clone → editor setup → local env setup → branch off main → code the change
  → test locally (lint, typecheck, unit tests, build) → push → open PR
  → CI runs the same checks → review → merge → CI re-runs on main
  → (if enabled) automatic deploy to production
```

Every step after "branch off main" repeats for every change, no matter how small.
