#!/usr/bin/env bash
# Fails when api/openapi.yaml breaks the contract at a base commit, unless
# LABELLED is true: a person read the change and added the breaking-api label.
# Usage: scripts/check-api-breaking.sh <base commit>
set -euo pipefail
cd "$(dirname "$0")/.."

base=${1:?usage: $0 <base commit>}
old=$(mktemp)
trap 'rm -f "$old"' EXIT

git cat-file -e "$base^{commit}"
if ! git cat-file -e "$base:api/openapi.yaml" 2>/dev/null; then
  echo "the base has no schema, so nothing can break"
  exit 0
fi
git show "$base:api/openapi.yaml" >"$old"
if go run github.com/oasdiff/oasdiff@v1.45.0 breaking --fail-on ERR "$old" api/openapi.yaml; then
  exit 0
fi
if [ "${LABELLED:-false}" = true ]; then
  echo "a breaking change, allowed by the breaking-api label"
  exit 0
fi
exit 1
