# Deploy (Reclaim)

Team ops for the production host. Local development does not use this.

Production runs with Docker Compose (`compose.yaml`, `Dockerfile.backend`, `Dockerfile.frontend`, `Caddyfile`). On the Reclaim host, after `server/.env` and the deploy SSH key (`~/.ssh/cs440_deploy`) are already in place, deploy is one command from the repo root:

```sh
./deploy/deploy.sh
```

The production checkout must be on `main` with no uncommitted tracked changes. The script fetches `origin/main` using the server's deploy key, fast-forwards, runs `docker compose up -d --build`, prints service status, and checks the API through Caddy at `https://course-advising-chatbot.us.reclaim.cloud/api/health`. The health check resolves that hostname to loopback while retaining TLS certificate verification, and retries during startup. This is a liveness check, not a live model/RAG evaluation.

For CI, the script also accepts a full commit SHA: `bash deploy/deploy.sh <sha>`. It deploys that checked commit even if main has advanced since CI began. It refuses commits outside `origin/main`, rollbacks, or divergent checkouts. An older queued run cannot replace a newer deployed commit. The script does not automatically roll back a failed deployment; a failed build/health check fails the job and needs investigation.

## CI checks

`.github/workflows/ci.yml` runs on pull requests targeting main, pushes to main, and manual runs:

- Node 22: locked npm install, ESLint, all Vitest tests, and the production TypeScript/Vite build with the real API/intake configuration.
- Python 3.12: install the root development requirements and run the entire `tests/` suite. Provider and embedding calls in these tests use fakes; no LLM/SMTP keys are supplied.
- Build both Dockerfiles for `linux/amd64`, matching production. Images are checked locally in the runner and are not published. Production still rebuilds from the checked source; these are not immutable prebuilt releases, and unpinned upstream dependencies can change between builds.

PR runs cannot deploy or read production secrets. When setting branch protection, select the actual check names shown by the first run: frontend, Python, and both container builds. Adding the workflow alone does not make checks mandatory.

## Enable CD after the workflow is merged

CD is implemented but stays off until the configuration below exists. No SSH credentials are committed. These are two different keys: the existing read-only key on Reclaim pulls from GitHub; the new CI SSH identity authenticates from GitHub to Reclaim.

1. On Reclaim, update the main checkout once to include this version of `deploy/deploy.sh` before enabling CD. Run the manual deploy and verify HTTPS. The CI runner invokes the script already installed on the host.
2. In GitHub **Settings → Environments**, create `production`, restrict deployments to `main`, and configure any team-required reviewers. Environment availability/protection options depend on the GitHub plan.
3. Add these **repository variables** under **Settings → Secrets and variables → Actions**:

   | Variable | Value |
   | --- | --- |
   | `RECLAIM_HOST` | SSH hostname from the Reclaim dashboard (may differ from the website domain) |
   | `RECLAIM_PORT` | SSH port from Reclaim; defaults to `22` if omitted |
   | `RECLAIM_USER` | Existing account permitted to run Docker in the production checkout |
   | `RECLAIM_PATH` | Absolute path to the repository on the server |
   | `RECLAIM_DEPLOY_ENABLED` | Set to `true` only after setup and the manual deploy succeed |

4. Add two **production environment secrets**:

   | Secret | Value |
   | --- | --- |
   | `RECLAIM_SSH_KEY` | Private SSH key whose public key is authorized for the deploy account on Reclaim |
   | `RECLAIM_KNOWN_HOSTS` | Verified SSH host-key entry for that host and port; nonstandard ports use `[host]:port` |

   Verify the host-key fingerprint through the Reclaim console or the server administrator before saving it. Do not disable host checking or discover and trust a key during the deployment job. The SSH account can run production commands; keep its private key in environment secrets only.

5. In **Actions → CI and Reclaim deployment → Run workflow**, choose `main` and check **deploy** for the first end-to-end run. After enabling, pushes to main deploy automatically only after all four checks succeed. A manual run with **deploy** unchecked only runs checks. A failed check prevents deployment.

Deployments share a concurrency group and do not interrupt a deployment already running. GitHub may replace pending runs with newer ones; the script's ancestry checks also prevent an older run from moving production backward. Builds happen on the existing host, so deployment is not zero-downtime and requires enough host disk space. Do not run the manual script concurrently with an Actions deployment.

GitHub references: [workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) and [deployment environments](https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments).

Keep production secrets on the server only: `.env`, private SSH keys, and any student data databases stay out of Git.
