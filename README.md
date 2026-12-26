# Exhibit

Upload a screenshot or a short recording with one `curl`, get a stable public URL, and paste it into a pull request. Reviewers see the image inline with no checkout and no sign-in, and captures stay out of Git history.

**Anyone with a URL can read the asset, even when the pull request is private.** Upload only synthetic captures. First check the screen, any file names it shows and the file's metadata for anything real. Confidential artifacts belong in CI storage with access control.

It is a Cloudflare Worker in front of a private R2 bucket. The bucket has no public address: every read and write goes through the Worker.

## Upload

```bash
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $ASSET_TOKEN" \
  -F "file=@before.png" \
  https://exhibit.example.com/upload
```

A `201` means the file is stored:

```json
{"url":"https://exhibit.example.com/a/87f012c2b4224a9aa614b1a30ad69293.png","type":"image/png","size":184320}
```

| | |
|---|---|
| Types | PNG, JPEG, WebP, GIF, MP4. The bytes, the declared type and the file extension must agree |
| Size | 25 MiB per file, one file per request |
| Limits | 500 uploads and 1 GiB per token per day, reset at 00:00 UTC ([how they count](docs/operating.md#upload-limits)) |
| Kept | Indefinitely |

An iOS Simulator or macOS recording is often QuickTime even when it is named `.mp4`, and gets `415`. Convert it:

```bash
ffmpeg -i flow.mov -c:v libx264 -pix_fmt yuv420p -movflags +faststart -an flow.mp4
```

In a pull request, embed images (`![Orders page, after](url)`) and link recordings (`[Checkout flow](url)`). GitHub serves embedded images through its own proxy, which may refuse large ones: its open-source version stops at 5 MB by default, and GitHub's own limit is unverified here.

## Errors

Every error is `{"error":{"code":"...","message":"..."}}`. [`api/openapi.yaml`](api/openapi.yaml) is the full contract.

| Status | Code | Meaning |
|---|---|---|
| 400 | `malformed_request` | Not multipart, or not exactly one non-empty file in `file` |
| 401 | `unauthorized` | Missing, wrong or revoked token |
| 404 | `not_found` | No such asset or path |
| 405 | `method_not_allowed` | There is no listing, replacement or deletion |
| 413 | `too_large` | Over 25 MiB. Cloudflare refuses bodies over your zone's own limit (100 MB on Free and Pro) before the Worker runs, with its own page |
| 415 | `unsupported_media` | A type not in the list, or a mismatch |
| 416 | `range_not_satisfiable` | The range starts past the end |
| 429 | `quota_exceeded` | Daily limit spent. `Retry-After` has the seconds left |
| 500 | `internal_error` | A fault or a bad configuration |
| 503 | `storage_unavailable` | R2 or the quota store failed. Try once more |

## Develop

You need Node 22.19 or later, `jq` and `shellcheck`. Nothing here needs a Cloudflare account.

```bash
npm ci
```

```bash
npm run check
```

`check` is what CI runs: generated types are current, ShellCheck, TypeScript, dead code, the Worker tests, then a smoke test over real HTTP. To run the service on `http://localhost:8787` with simulated storage:

```bash
npm run dev
```

The first run writes a token to `.dev-token`. In another terminal:

```bash
ASSET_TOKEN=$(cat .dev-token) scripts/smoke.sh http://localhost:8787
```

After changing `api/openapi.yaml` or `wrangler.jsonc`, run `npm run generate` and commit the result.

## Where things are

- [`docs/operating.md`](docs/operating.md): first deployment, tokens, limits, rollback, removing an asset, metrics, cost, moving storage to the NAS
- [`docs/decisions/`](docs/decisions/README.md): settled choices and why
- [`integrations/kstack/`](integrations/kstack/README.md): the patch that makes kstack's agent loop use this
