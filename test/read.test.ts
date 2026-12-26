import { reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Asset, env, fixture, refusal, send, uploadFixture } from "./helpers";

const video = fixture("flow.mp4");
const size = video.byteLength;
let asset: Asset;

beforeEach(async () => {
  asset = await uploadFixture("flow.mp4", "video/mp4");
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const get = (headers: Record<string, string> = {}) => send(asset.url, { headers });

describe("GET and HEAD", () => {
  const expected = {
    "accept-ranges": "bytes",
    "cache-control": "public, max-age=86400",
    "content-disposition": "inline",
    "content-length": String(size),
    "content-type": "video/mp4",
    etag: expect.stringMatching(/^"[0-9a-f]+"$/),
    "x-content-type-options": "nosniff",
  };

  it("sends exactly these headers and sets no cookie", async () => {
    expect(Object.fromEntries((await get()).headers)).toEqual(expected);
  });

  it("answers HEAD with the same headers and no body, and ignores Range", async () => {
    const head = await send(asset.url, { method: "HEAD", headers: { Range: "bytes=0-1" } });
    expect(head.status).toBe(200);
    expect(Object.fromEntries(head.headers)).toEqual(expected);
    expect((await head.bytes()).byteLength).toBe(0);
  });

  it("answers 304 when the caller's copy is current", async () => {
    const etag = (await get()).headers.get("ETag")!;
    for (const header of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
      expect((await get({ "If-None-Match": header })).status).toBe(304);
    }
    expect((await get({ "If-None-Match": '"other"' })).status).toBe(200);
  });
});

describe("byte ranges", () => {
  it.each([
    ["bytes=0-99", 0, 99],
    ["bytes=100-", 100, size - 1],
    ["bytes=-50", size - 50, size - 1],
    [`bytes=0-${size * 2}`, 0, size - 1],
    [`bytes=-${size * 2}`, 0, size - 1],
    [`bytes=${size - 1}-${size - 1}`, size - 1, size - 1],
  ])("serves %s", async (range, start, end) => {
    const response = await get({ Range: range });
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe(`bytes ${start}-${end}/${size}`);
    expect(response.headers.get("Content-Length")).toBe(String(end - start + 1));
    expect(await response.bytes()).toEqual(video.slice(start, end + 1));
  });

  it.each([`bytes=${size}-`, "bytes=-0"])("refuses %s", async (range) => {
    const response = await get({ Range: range });
    expect(response.headers.get("Content-Range")).toBe(`bytes */${size}`);
    expect(await refusal(response)).toEqual([416, "range_not_satisfiable"]);
  });

  it.each(["bytes=0-1,5-6", "bytes=9-2", "bytes=-", "items=0-1", "nonsense"])(
    "serves the whole file for %s",
    async (range) => {
      const response = await get({ Range: range });
      expect(response.status).toBe(200);
      expect(await response.bytes()).toEqual(video);
    },
  );

  it("honours If-Range", async () => {
    const etag = (await get()).headers.get("ETag")!;
    expect((await get({ Range: "bytes=0-9", "If-Range": etag })).status).toBe(206);
    expect((await get({ Range: "bytes=0-9", "If-Range": '"old"' })).status).toBe(200);
  });
});

describe("what does not exist", () => {
  const id = "0".repeat(32);

  it.each([{}, { method: "HEAD" }, { headers: { Range: "bytes=0-1" } }])("answers 404 for an unknown asset", async (init) => {
    const response = await send(`/a/${id}.png`, init as RequestInit);
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers 404 for a real ID with another extension", async () => {
    expect((await send(asset.url.replace(/mp4$/, "png"))).status).toBe(404);
  });

  it.each(["/", "/a", "/a/", `/a/${id}`, `/a/${id}.svg`, `/a/${id.slice(1)}.png`, "/a/../upload2", `/A/${id}.png`])(
    "has nothing at %s",
    async (path) => {
      expect(await refusal(await send(path))).toEqual([404, "not_found"]);
    },
  );

  it("offers no replacement, deletion or listing", async () => {
    for (const method of ["PUT", "POST", "PATCH", "DELETE"]) {
      const response = await send(asset.url, { method });
      expect(response.headers.get("Allow")).toBe("GET, HEAD");
      expect(await refusal(response)).toEqual([405, "method_not_allowed"]);
    }
    expect(await refusal(await send("/upload"))).toEqual([405, "method_not_allowed"]);
    expect((await get()).status).toBe(200);
  });
});

it("answers 503 when storage fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fail = () => Promise.reject(new Error(`no ${asset.url}`));
  const broken = { ...env, ASSETS: { get: fail, head: fail } as unknown as R2Bucket };
  expect(await refusal(await send(asset.url, {}, broken))).toEqual([503, "storage_unavailable"]);
  expect((await send(asset.url, { method: "HEAD" }, broken)).status).toBe(503);
  expect(JSON.stringify(log.mock.calls)).not.toContain("/a/");
});
