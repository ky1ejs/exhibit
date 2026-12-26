# 0003: An upload is read whole before it is stored

Date: 2026-12-26

**Choice.** The Worker counts the body as it arrives, stops at 25 MiB plus 16 KiB for the multipart parts, parses it with the platform's `formData()`, checks it, then writes it to R2 in one put.

**Reason.** Nothing is stored until every check has passed, so a refused upload can't leave an object. Streaming to R2 would need our own multipart parser, and a cleanup step for bodies that turn out bad at the end.

**Trade-off.** One Worker instance has 128 MB. Several uploads near 25 MiB landing on the same instance at once could exceed it, and those callers would get Cloudflare's own error page, not our JSON. Ordinary screenshots are a hundredth of that. Not reproduced: local Workers don't enforce the limit.

**Reopen if** the Worker's Metrics tab shows `Exceeded memory limit`, or the size limit rises.
