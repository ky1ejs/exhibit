# 0001: Daily limits are counted in a Durable Object

Date: 2026-12-26

**Choice.** One Durable Object per token name holds the day's upload count and bytes, and takes one request at a time.

**Reason.** The limits bound what a leaked token can cost, so they must hold when uploads race. Workers' rate limiting binding is documented as approximate, has windows of only 10 or 60 seconds, and can't bound a day's bytes. KV has no atomic add.

**Cost.** Two extra calls per upload, and uploads stop when Durable Objects are down.

**Reopen if** one token needs more uploads per second than one object serves.
