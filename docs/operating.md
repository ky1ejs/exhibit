# Operating

Two deployments, `test` and `production`, each with its own Worker, bucket, tokens and metrics. Commands below use `production`; swap in `test`. `exhibit.example.com` stands for your domain.

## What a deployment needs

| Thing | Name | Where it is set |
|---|---|---|
| Domain, on a Cloudflare zone you own | `exhibit.example.com`, `exhibit-test.example.com` | `routes` and `ASSET_ORIGIN` in `wrangler.jsonc` |
| R2 bucket, Standard class, private | `exhibit-production`, `exhibit-test` | `r2_buckets` (binding `ASSETS`) |
| Durable Object | class `UploadQuota` (binding `QUOTA`) | created by the first deploy |
| Analytics Engine dataset | `exhibit_production` | created by the first write (binding `METRICS`) |
| Secrets, one per token | `UPLOAD_TOKEN_SHA256_<NAME>` | `scripts/issue-token.sh` |
| Workers Paid | $5 a month per account | Cloudflare dashboard |

Workers Free allows 10 ms of CPU per request. A 25 MiB upload took about 0.6 s of CPU across the whole local process, simulated R2 included, so expect large uploads to fail on Free. Nobody has measured it on Cloudflare yet.

Keep the domain on its own host name, one that shares no cookies with anything you sign in to.

## First deployment

Do all of this for `test`, run the live checks, then repeat for `production`.

1. Replace the placeholder domains in `wrangler.jsonc`, in both `routes` and `ASSET_ORIGIN`. `scripts/deploy.sh` refuses a placeholder, or an origin that isn't the route's.
2. Sign in and create the bucket:

   ```bash
   npx wrangler login
   ```

   ```bash
   npx wrangler r2 bucket create exhibit-production
   ```

3. Check that the bucket has no public address. The first should say disabled, the second should list nothing:

   ```bash
   npx wrangler r2 bucket dev-url get exhibit-production
   ```

   ```bash
   npx wrangler r2 bucket domain list exhibit-production
   ```

4. Deploy:

   ```bash
   scripts/deploy.sh production
   ```

5. Issue a token (below).
6. Check it from outside:

   ```bash
   ASSET_TOKEN=<the token> scripts/smoke.sh https://exhibit.example.com smoke-urls.txt
   ```

7. Set the budget alert (see [Cost](#cost)).

### Live checks

These need a browser, a deployed `test` and a pull request you may edit. `smoke-urls.txt` holds `before.png`, `after.png`, a second `before.png` and `flow.mp4`, in that order.

1. In a scratch pull request, embed URLs 1 and 2 with `![Orders, before](url)` and `![Orders, after](url)`, and link URL 4 with `[Status change, recording](url)`.
2. Open the pull request in a private window, or signed in as someone else. Both images show inline. The recording's link plays and seeks.
3. Rotate the token (below), then check that the old URLs still work:

   ```bash
   while read -r url; do curl --silent --output /dev/null --write-out '%{http_code}\n' "$url"; done < smoke-urls.txt
   ```

   It prints `200` four times. An upload with the old token gets `401`.

## Tokens

A token can add a file. It can't read, list, replace or delete. Give each agent environment its own, so you can revoke one alone.

**Issue.** It prints the token once and stores only its hash. Put it in the agent environment's secret store as `ASSET_TOKEN`.

```bash
scripts/issue-token.sh production KSTACK
```

**Rotate.** Issue a token under a new name (`KSTACK_2`), move the agent to it, then revoke the old name. The new name starts with a fresh daily limit. Reusing the name replaces the token at once, with no overlap.

**Revoke, in an emergency.** This deploys at once, and leaves other tokens and every existing link alone:

```bash
npx wrangler secret delete UPLOAD_TOKEN_SHA256_KSTACK --env production
```

Then confirm that an upload with the token gets `401`. Look at its recent uploads in the metrics below. `npx wrangler secret list --env production` shows the names still live.

Never give a token to a workflow that runs a fork's code, and turn shell tracing off (`set +x`) around any command that uses one.

## Upload limits

`UPLOAD_LIMITS` in `wrangler.jsonc` sets `uploadsPerDay` and `bytesPerDay`. `default` covers every token without an entry of its own:

```jsonc
"UPLOAD_LIMITS": {
  "default": { "uploadsPerDay": 500, "bytesPerDay": 1073741824 },
  "KSTACK": { "uploadsPerDay": 2000, "bytesPerDay": 5368709120 }
}
```

- The count is exact and global: one Durable Object per token name handles one request at a time, so parallel uploads can't pass a limit together.
- Each authenticated upload request counts as one, refused ones included. A request with no valid token counts for nobody.
- Bytes count once the file has passed its checks. They aren't given back if the write to R2 then fails.
- Both counts reset at 00:00 UTC. To lift a limit sooner, raise it and deploy.
- If the count can't be read, the upload is refused with `503`.

Reads have no limit here. For a flood of reads, add a Cloudflare rate limiting rule on the zone.

## Roll back

```bash
npx wrangler deployments list --env production
```

```bash
npx wrangler rollback <version-id> --env production
```

A rollback changes code and settings, never stored files or links. **Secrets belong to a version, so rolling back past a revocation can bring the revoked token back.** After every rollback, run `npx wrangler secret list --env production` and delete any name that should be gone. Then run the smoke test.

Cloudflare refuses a rollback past a change to the Durable Object class.

## Remove an asset

Only an operator can, with Cloudflare access. **Removing an object can't recall copies people or caches already hold.** If it showed a live credential, revoke that credential first.

1. Delete the object. The key is the URL's path without its leading slash, and `--remote` matters: without it, Wrangler deletes from local storage.

   ```bash
   npx wrangler r2 object delete exhibit-production/a/<id>.png --remote
   ```

2. Check that the URL gives `404`.
3. Purge GitHub's copy. Open the pull request, copy the image's own address (`https://camo.githubusercontent.com/...`), then:

   ```bash
   curl -X PURGE https://camo.githubusercontent.com/<the rest of the address>
   ```

4. Browsers and other proxies may keep a copy for up to a day (`max-age=86400`).

The Worker uses no Cloudflare cache, so there is normally nothing to purge there. If you ever turn on Workers Cache or put a cache in front, purge the URL there too.

## Metrics and logs

Each request writes one data point to Analytics Engine, kept three months: `index1` operation, `blob1` outcome, `blob2` token name, `double1` status, `double2` bytes stored. No data point or log line holds a token, a file name, a key or a URL. Uploads, failures and bytes per day, for `POST https://api.cloudflare.com/client/v4/accounts/<account>/analytics_engine/sql` with an Account Analytics read token:

```sql
SELECT
  toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day,
  index1 AS operation,
  blob1 AS outcome,
  blob2 AS token,
  SUM(_sample_interval) AS requests,
  SUM(_sample_interval * double2) AS stored_bytes
FROM exhibit_production
WHERE timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day, operation, outcome, token
ORDER BY day DESC
```

For totals, use the R2 bucket's Metrics tab (storage, Class A and B operations) and the Worker's (requests, CPU). Those are what Cloudflare bills. A Worker killed for CPU or memory writes no data point and shows only in the Worker's tab.

Two places outside the Worker's logs still show asset URLs, to people with access to the Cloudflare account: `wrangler tail` while it runs, and the zone's HTTP traffic analytics. Don't turn on `invocation_logs`, traces or Logpush for this Worker: each records full URLs.

## Cost

Prices read on 2026-12-26 from the source of Cloudflare's [R2](https://developers.cloudflare.com/r2/pricing/) and [Workers](https://developers.cloudflare.com/workers/platform/pricing/) pricing pages. Read them again before you deploy.

**R2 Standard storage goes from $0.015 to $0.0185 per GB-month.** A subscription started before 1 January 2027 keeps the old price until 15 March 2027. One started later pays the new price from the start.

At 25 pull requests a day and 10 MB each, storage grows by 91 GB a year. The first 10 GB are free, and partial GB round up:

| After | Stored | Per month at $0.0185 | At the old $0.015 |
|---|---|---|---|
| 1 year | 91 GB | $1.50 | $1.22 |
| 5 years | 456 GB | $8.26 | $6.69 |

Storage reaches $10 a month at about 550 GB (six years) and $20 at about 1,090 GB (twelve).

The rest, at this volume:

- **Workers Paid:** $5 a month per account, the largest cost here for the first few years unless the account already pays it. It includes 10 million requests, then $0.30 per million.
- **R2 operations:** an upload is one Class A operation (1 million a month free, then $4.50 per million). A read is one Class B, two for a range or a conditional read (10 million free, then $0.36 per million). Egress is free.
- **Durable Objects and Analytics Engine:** two Durable Object calls per upload and one data point per request, inside what Workers Paid includes.

Set an alert at $5: dashboard, **Manage Account > Billing > Billable Usage > Create budget alert**. It covers usage-based spend for the whole account, emails once per billing period, and stops nothing. It is only for pay-as-you-go accounts. Workers has a separate spending limit that can reject requests.

Look at storage again when it costs $10 to $20 a month. There is no expiry until the real volume says one is needed.

## Move storage to the NAS later

An object's key is its URL's path (`a/<id>.<ext>`), and its type follows from the extension, so a plain copy of the bucket as files keeps every link.

1. Copy the bucket to the NAS with `rclone copy`, keeping the paths.
2. Compare the bytes on both sides with `rclone check --download`, not only names and sizes.
3. Serve the files through Cloudflare Tunnel on the same domain, with the headers `test/read.test.ts` checks: type, length, `inline`, `nosniff` and ranges.
4. Test old URLs from real pull requests against it.
5. Only then delete anything from R2.
