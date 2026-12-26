#!/usr/bin/env bash
# Everything a pull request must pass, the same here and in CI. It touches
# nothing on Cloudflare and needs no login.
set -euo pipefail
cd "$(dirname "$0")/.."
export WRANGLER_SEND_METRICS=false

before=$(cat src/api.gen.ts src/worker-env.gen.d.ts)
npm run --silent generate >/dev/null
if [ "$before" != "$(cat src/api.gen.ts src/worker-env.gen.d.ts)" ]; then
  echo "the generated types were stale; commit the new src/*.gen* files" >&2
  exit 1
fi

shellcheck scripts/*.sh
node --test .github/scripts/review-gate.test.cjs
npm run --silent typecheck
npm run --silent dead-code
npm run --silent test
scripts/smoke-local.sh
