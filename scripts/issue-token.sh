#!/usr/bin/env bash
# Issues one upload token: stores its SHA-256 as a Worker secret and prints the
# token, once, on standard output. Reusing a name replaces that token.
# Usage: scripts/issue-token.sh <test|production> <NAME>
set -euo pipefail
cd "$(dirname "$0")/.."

target=${1:-}
name=${2:-}
case "$target" in test | production) ;; *) echo "usage: $0 <test|production> <NAME>" >&2; exit 2 ;; esac
if ! [[ $name =~ ^[A-Z][A-Z0-9_]{0,39}$ ]]; then
  echo "the name must be capitals, digits and underscores, such as KSTACK" >&2
  exit 2
fi

token=$(openssl rand -hex 32)
printf '%s' "$token" | openssl dgst -sha256 -r | cut -d' ' -f1 |
  npx wrangler secret put "UPLOAD_TOKEN_SHA256_$name" --env "$target" >&2
printf '%s\n' "$token"
