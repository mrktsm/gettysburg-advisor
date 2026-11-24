#!/usr/bin/env bash
# GitHub runner entry point. The existing server-to-GitHub deploy key stays on Reclaim.
set -euo pipefail

: "${RECLAIM_HOST:?Set RECLAIM_HOST}"
: "${RECLAIM_USER:?Set RECLAIM_USER}"
: "${RECLAIM_PATH:?Set RECLAIM_PATH}"
: "${RECLAIM_SSH_KEY:?Set RECLAIM_SSH_KEY}"
: "${RECLAIM_KNOWN_HOSTS:?Set RECLAIM_KNOWN_HOSTS}"
: "${GITHUB_SHA:?Set GITHUB_SHA to the checked commit}"
port=${RECLAIM_PORT:-22}

[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid commit SHA.' >&2; exit 1; }
[[ "$port" =~ ^[0-9]+$ && "$port" -ge 1 && "$port" -le 65535 ]] || { echo 'Invalid SSH port.' >&2; exit 1; }
[[ "$RECLAIM_HOST" != -* && "$RECLAIM_USER" != -* ]] || { echo 'Invalid SSH destination.' >&2; exit 1; }
[[ "$RECLAIM_PATH" == /* ]] || { echo 'RECLAIM_PATH must be absolute.' >&2; exit 1; }

umask 077
ssh_dir=$(mktemp -d)
trap 'rm -rf "$ssh_dir"' EXIT
printf '%s\n' "$RECLAIM_SSH_KEY" > "$ssh_dir/key"
printf '%s\n' "$RECLAIM_KNOWN_HOSTS" > "$ssh_dir/known_hosts"

# printf %q quotes the path for the explicitly selected remote Bash, including spaces.
printf 'set -euo pipefail\ncd -- %q\nbash deploy/deploy.sh %q\n' "$RECLAIM_PATH" "$GITHUB_SHA" |
  ssh -F /dev/null -T -p "$port" -l "$RECLAIM_USER" \
    -i "$ssh_dir/key" \
    -o BatchMode=yes \
    -o IdentitiesOnly=yes \
    -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile="$ssh_dir/known_hosts" \
    -o ConnectTimeout=15 \
    "$RECLAIM_HOST" 'bash -se'
