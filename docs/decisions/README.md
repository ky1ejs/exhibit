# Decision records

One file per settled choice. A changed decision gets a new record that supersedes the old one; the old one stays.

- [0001](0001-quotas-in-a-durable-object.md): daily limits are counted in one Durable Object per token, not with the rate limiting binding
- [0002](0002-one-secret-per-token-holding-its-hash.md): each upload token is its own Worker secret, holding only the token's hash
- [0003](0003-uploads-are-held-in-memory.md): an upload is read whole and checked before anything is stored
- [0004](0004-assets-are-cached-for-a-day.md): assets are cached for a day, and not at Cloudflare's edge
- [0005](0005-a-person-deploys.md): a person deploys from their own machine; CI holds no Cloudflare credential
