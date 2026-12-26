#!/usr/bin/env bash
# Checks a running service from outside, over HTTP, with the synthetic fixtures.
# It uploads four files, which stay: run it against local or test, and against
# production only right after a deploy.
# Usage: ASSET_TOKEN=... scripts/smoke.sh <origin> [file to write the URLs to]
set -euo pipefail

origin=${1:?usage: ASSET_TOKEN=... $0 <origin> [url file]}
urls=${2:-/dev/null}
: "${ASSET_TOKEN:?set ASSET_TOKEN}"
fixtures="$(dirname "$0")/../test/fixtures"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# A file, not an argument: ps shows arguments to every user.
(umask 077 && printf 'Authorization: Bearer %s\n' "$ASSET_TOKEN" >"$work/auth")

fail() { echo "FAIL $1" >&2; exit 1; }
expect() { # what, wanted, got
  [ "$2" = "$3" ] || fail "$1: wanted $2, got $3"
  echo "ok   $1"
}
status() { curl --silent --show-error --output "$work/body" --dump-header "$work/headers" --write-out '%{http_code}' "$@"; }
header() { tr -d '\r' <"$work/headers" | awk -v name="$1" 'tolower($1) == name ":" { sub(/^[^ ]* /, ""); print }'; }
upload() { status -H "@$work/auth" -F "file=@$1" "$origin/upload"; }

: >"$work/urls"
for file in before.png after.png before.png flow.mp4; do
  expect "upload $file" 201 "$(upload "$fixtures/$file")"
  url=$(jq -er .url "$work/body")
  expect "$file size" "$(wc -c <"$fixtures/$file" | tr -d ' ')" "$(jq -r .size "$work/body")"
  type=$(jq -r .type "$work/body")
  [[ $url == "$origin/a/"* ]] || fail "$file: the returned URL is not on $origin"
  expect "read $file with no credentials" 200 "$(status "$url")"
  cmp "$work/body" "$fixtures/$file" || fail "$file: the bytes differ"
  expect "$file type" "$type" "$(header content-type)"
  expect "$file sets no cookie" "" "$(header set-cookie)"
  echo "$url" >>"$work/urls"
done
expect "four uploads, four URLs" 4 "$(sort -u "$work/urls" | wc -l | tr -d ' ')"

size=$(wc -c <"$fixtures/flow.mp4" | tr -d ' ')
expect "HEAD" 200 "$(status --head "$url")"
expect "HEAD length" "$size" "$(header content-length)"
expect "range" 206 "$(status -H 'Range: bytes=100-199' "$url")"
expect "range header" "bytes 100-199/$size" "$(header content-range)"
cmp "$work/body" <(tail -c +101 "$fixtures/flow.mp4" | head -c 100) || fail "the range's bytes differ"

expect "no token" 401 "$(status -F "file=@$fixtures/before.png" "$origin/upload")"
echo '<!doctype html><p>hi</p>' >"$work/page.html"
expect "HTML" 415 "$(upload "$work/page.html")"
expect "HTML named .png" 415 "$(status -H "@$work/auth" -F "file=@$work/page.html;filename=a.png" "$origin/upload")"
head -c 27000000 /dev/zero >"$work/large.png"
expect "over 25 MiB" 413 "$(upload "$work/large.png")"
expect "over 25 MiB, chunked" 413 "$(status -H "@$work/auth" -H 'Transfer-Encoding: chunked' -F "file=@$work/large.png" "$origin/upload")"
expect "unknown asset" 404 "$(status "$origin/a/00000000000000000000000000000000.png")"

cp "$work/urls" "$urls"
echo "all passed"
