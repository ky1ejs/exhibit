# 0002: One Worker secret per token, holding its hash

Date: 2026-12-26

**Choice.** `UPLOAD_TOKEN_SHA256_<NAME>` holds the SHA-256 of one random 32-byte token. The Worker accepts any token whose hash it finds.

**Reason.** Deleting one secret revokes one token. A single secret listing them all can't be edited without keeping a copy elsewhere, because Cloudflare never shows a secret's value again. With the hash, neither the Worker nor its configuration holds a usable token. Plain SHA-256 is enough for a random token and would not be for a password.

**Rejected.** A token table in KV or D1: another store to secure and administer, for a handful of tokens.

**Reopen if** tokens number in the dozens, or people other than the owner issue them.
