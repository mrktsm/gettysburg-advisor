# Deploy (Reclaim)

Team ops for the production host. Local development does not use this.

Production runs with Docker Compose (`compose.yaml`, `Dockerfile.backend`, `Dockerfile.frontend`, `Caddyfile`). On the Reclaim host, after `server/.env` and the deploy SSH key (`~/.ssh/cs440_deploy`) are already in place, deploy is one command from the repo root:

```sh
./deploy/deploy.sh
```

That script refuses to run if you have uncommitted tracked changes, pulls `origin/main` using the deploy key (`GIT_SSH_COMMAND` is set inside the script — you do not type it), runs `docker compose up -d --build`, prints service status, and checks `http://127.0.0.1/api/health`.

Keep production secrets on the server only: `.env`, private SSH keys, and any student data databases stay out of Git.
