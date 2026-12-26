#!/usr/bin/env bash
# Runs the Worker on http://localhost:8787 with simulated R2 and Durable
# Objects. The first run writes a token for this checkout to .dev-token, which
# git ignores.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .dev-token ] || (umask 077 && openssl rand -hex 32 >.dev-token)
hash=$(tr -d '\n' <.dev-token | openssl dgst -sha256 -r | cut -d' ' -f1)

export WRANGLER_SEND_METRICS=false
# Not .dev.vars: `wrangler types` reads that file, so the generated types would
# differ between a checkout that has run this and one that hasn't.
exec node_modules/.bin/wrangler dev --port 8787 --var "UPLOAD_TOKEN_SHA256_DEV:$hash" "$@"
