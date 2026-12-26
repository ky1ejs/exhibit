#!/usr/bin/env bash
# Deploys one environment. Tests never call this, and it runs no tests.
# Usage: scripts/deploy.sh <test|production>
set -euo pipefail
cd "$(dirname "$0")/.."

target=${1:-}
case "$target" in test | production) ;; *) echo "usage: $0 <test|production>" >&2; exit 2 ;; esac

# The config this deploy would use, comments and other environments left out.
config=$(node --input-type=module -e '
  import { unstable_readConfig } from "wrangler";
  const { vars, routes, r2_buckets } = unstable_readConfig({ config: "wrangler.jsonc", env: process.argv[1] });
  console.log(vars.ASSET_ORIGIN, routes[0].pattern, r2_buckets[0].bucket_name);
' "$target")
read -r origin host bucket <<<"$config"

if [[ $host == *example.com ]]; then
  echo "wrangler.jsonc still has the placeholder domain $host for $target" >&2
  exit 1
fi
if [[ $origin != "https://$host" ]]; then
  echo "ASSET_ORIGIN is $origin but the $target route is $host, so returned links would not work" >&2
  exit 1
fi

echo "deploying $target: $origin, bucket $bucket" >&2
exec npx wrangler deploy --env "$target"
