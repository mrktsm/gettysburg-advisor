#!/usr/bin/env bash
set -euo pipefail

# Navigate to the repository root.
cd "$(dirname "$0")/.."

# Stop if tracked files have uncommitted changes.
if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "Error: Uncommitted changes found."
    git status --short
    exit 1
fi

# Update from the team's main branch.
echo "Pulling latest changes..."
GIT_SSH_COMMAND="ssh -i ~/.ssh/cs440_deploy -o IdentitiesOnly=yes" \
    git pull --ff-only origin main

# Build and start the application.
echo "Deploying CS440..."
docker compose up -d --build

# Check service status.
docker compose ps

# Verify the local API.
curl --fail --silent --show-error \
    http://127.0.0.1/api/health

echo
echo "Deployment completed."
