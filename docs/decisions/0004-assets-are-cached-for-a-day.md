# 0004: Assets are cached for a day, and not at the edge

Date: 2026-12-26

**Choice.** Reads send `Cache-Control: public, max-age=86400` and an ETag. The Worker uses neither the Cache API nor Workers Cache.

**Reason.** The bytes never change, so a year and `immutable` would be correct for the content. But someone will upload the wrong capture one day, and every cache that kept it for a year would outlive its removal. A day limits that, and the ETag makes the next check cheap. An edge cache would save a fraction of a cent and add a place to purge.

**Reopen if** R2 reads pass the free 10 million a month.
