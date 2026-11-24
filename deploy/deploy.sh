#!/usr/bin/env bash
set -euo pipefail

# Navigate to the repository root.
cd "$(dirname "$0")/.."

# CI passes the exact commit whose tests/builds succeeded; manual deploys use main.
target=${1:-}
if [[ $# -gt 1 || ( -n "$target" && ! "$target" =~ ^[0-9a-f]{40}$ ) ]]; then
    echo "Usage: $0 [full-commit-sha]" >&2
    exit 1
fi
if [[ "$(git symbolic-ref --quiet --short HEAD)" != main ]]; then
    echo 'Error: Deploy from the main branch on the production host.' >&2
    exit 1
fi

# Stop if tracked files have uncommitted changes.
if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "Error: Uncommitted changes found."
    git status --short
    exit 1
fi

# Fetch main, then fast-forward to the tested commit (or latest main manually).
echo "Fetching main..."
GIT_SSH_COMMAND="ssh -i ~/.ssh/cs440_deploy -o IdentitiesOnly=yes" \
    git fetch origin main
target=${target:-$(git rev-parse origin/main)}
git merge-base --is-ancestor "$target" origin/main || {
    echo 'Error: Deployment commit is not on origin/main.' >&2
    exit 1
}
git merge-base --is-ancestor HEAD "$target" || {
    echo 'Error: Deployment would roll back or diverge from the current checkout.' >&2
    exit 1
}
git merge --ff-only "$target"
echo "Deploying commit $(git rev-parse HEAD)"

# Build and start the application.
echo "Deploying CS440..."
docker compose up -d --build

# Check service status.
docker compose ps

# Caddy serves the configured HTTPS hostname, not the loopback HTTP host.
# Retry while the backend initializes and Caddy obtains/loads its certificate.
public_host=course-advising-chatbot.us.reclaim.cloud
curl --fail --silent --show-error \
    --retry 12 --retry-delay 5 --retry-connrefused --retry-all-errors \
    --connect-timeout 5 --max-time 10 \
    --resolve "$public_host:443:127.0.0.1" \
    "https://$public_host/api/health"

echo
echo "Deployment completed."
