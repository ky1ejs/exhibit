# 0005: A person deploys, from their own machine

Date: 2026-12-26

**Choice.** `scripts/deploy.sh` is the only way out. No workflow has a Cloudflare credential.

**Reason.** Deploys will be rare, and a CI credential that can deploy can also read and delete every asset. Tests need no account, so CI needs none either.

**Reopen if** deploys become frequent. Use a GitHub environment limited to the default branch, and a token that can edit this Worker only.
