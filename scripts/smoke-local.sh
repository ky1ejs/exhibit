#!/usr/bin/env bash
# Starts the Worker locally, runs scripts/smoke.sh against it over HTTP, stops it.
set -euo pipefail
cd "$(dirname "$0")/.."

if curl --silent --output /dev/null http://localhost:8787/; then
  echo "port 8787 is taken; stop what uses it first" >&2
  exit 1
fi

log=$(mktemp)
state=$(mktemp -d)
scripts/dev.sh --persist-to "$state" >"$log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; rm -rf "$log" "$state"' EXIT

for _ in $(seq 60); do
  if curl --silent --output /dev/null http://localhost:8787/; then
    ASSET_TOKEN=$(cat .dev-token) scripts/smoke.sh http://localhost:8787
    exit
  fi
  sleep 0.5
done
cat "$log" >&2
echo "the local Worker did not start" >&2
exit 1
