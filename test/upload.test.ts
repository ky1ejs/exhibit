import { reset } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { auth, env, fixture, formOf, objectCount, refusal, send, upload, uploadFixture } from "./helpers";

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const MIB = 1024 * 1024;

/** A PNG signature followed by zeros. */
function pngOfSize(size: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  bytes.set(fixture("before.png").subarray(0, 8));
  return bytes;
}

describe("a valid upload", () => {
  it.each([
    ["before.png", "image/png", "png"],
    ["photo.jpg", "image/jpeg", "jpg"],
    ["picture.webp", "image/webp", "webp"],
    ["flow.gif", "image/gif", "gif"],
    ["flow.mp4", "video/mp4", "mp4"],
  ])("stores %s and serves the same bytes", async (name, type, ext) => {
    const response = await upload(formOf(fixture(name), name, type));
    expect(response.status).toBe(201);
    const asset = await response.json<{ url: string }>();
    expect(asset).toEqual({
      url: expect.stringMatching(new RegExp(`^http://localhost:8787/a/[0-9a-f]{32}\\.${ext}$`)),
      type,
      size: fixture(name).byteLength,
    });

    const read = await send(asset.url);
    expect(read.status).toBe(200);
    expect(read.headers.get("Content-Type")).toBe(type);
    expect(await read.bytes()).toEqual(fixture(name));
  });

  it("takes the type from the extension when curl sends application/octet-stream", async () => {
    const response = await upload(formOf(fixture("flow.mp4"), "flow.mp4", "application/octet-stream"));
    expect(response.status).toBe(201);
  });

  it("gives a .jpeg the canonical extension", async () => {
    const response = await upload(formOf(fixture("photo.jpg"), "PHOTO.JPEG", "image/jpeg"));
    expect((await response.json<{ url: string }>()).url).toMatch(/\.jpg$/);
  });

  it("never overwrites an earlier upload of the same file name", async () => {
    const first = await uploadFixture("before.png", "image/png");
    const again = await upload(formOf(fixture("after.png"), "before.png", "image/png"));
    const second = await again.json<{ url: string }>();
    expect(second.url).not.toBe(first.url);
    expect(await (await send(first.url)).bytes()).toEqual(fixture("before.png"));
    expect(await (await send(second.url)).bytes()).toEqual(fixture("after.png"));
  });

  it("refuses to replace an existing object when an ID repeats", async () => {
    vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => array);
    const first = await uploadFixture("before.png", "image/png");
    expect(first.url).toContain("0".repeat(32));
    expect(await refusal(await upload(formOf(fixture("after.png"), "after.png", "image/png")))).toEqual([
      503,
      "storage_unavailable",
    ]);
    expect(await (await send(first.url)).bytes()).toEqual(fixture("before.png"));
  });

  it("builds the URL from ASSET_ORIGIN, not from the request", async () => {
    const response = await send("https://evil.example/upload", {
      method: "POST",
      headers: { ...auth(), Host: "evil.example", "X-Forwarded-Host": "evil.example" },
      body: formOf(fixture("before.png"), "before.png", "image/png"),
    });
    expect((await response.json<{ url: string }>()).url).toMatch(/^http:\/\/localhost:8787\/a\//);
  });

  it("accepts a file of exactly 25 MiB", async () => {
    const response = await upload(formOf(pngOfSize(25 * MIB), "big.png", "image/png"));
    expect(response.status).toBe(201);
    expect((await response.json<{ size: number }>()).size).toBe(25 * MIB);
  });
});

describe("credentials", () => {
  const body = () => formOf(fixture("before.png"), "before.png", "image/png");

  it.each([
    ["no header", {}],
    ["a wrong token", auth("wrong")],
    ["another scheme", { Authorization: "Basic YWxwaGEtdG9rZW4=" }],
    ["an empty token", { Authorization: "Bearer " }],
    ["the stored hash itself", auth(env.UPLOAD_TOKEN_SHA256_BETA)],
  ] as [string, Record<string, string>][])("refuses %s", async (_name, headers) => {
    const response = await send("/upload", { method: "POST", headers, body: body() });
    expect(response.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(await refusal(response)).toEqual([401, "unauthorized"]);
    expect(await objectCount()).toBe(0);
  });

  it("does not read the body first", async () => {
    const pull = vi.fn();
    const stream = new ReadableStream({ pull }, { highWaterMark: 0 });
    const response = await send("/upload", { method: "POST", headers: auth("wrong"), body: stream });
    expect(response.status).toBe(401);
    expect(pull).not.toHaveBeenCalled();
  });

  it("revokes one token without touching the other or any link", async () => {
    const uploaded = await upload(body(), "beta-token");
    const { url } = await uploaded.json<{ url: string }>();

    const { UPLOAD_TOKEN_SHA256_BETA: _revoked, ...afterRevoking } = env;
    expect((await upload(body(), "beta-token", afterRevoking)).status).toBe(401);
    expect((await upload(body(), "alpha-token", afterRevoking)).status).toBe(201);
    expect((await send(url, {}, afterRevoking)).status).toBe(200);
  });

  it("ignores a secret that is not a SHA-256", async () => {
    const broken = { ...env, UPLOAD_TOKEN_SHA256_EMPTY: "", UPLOAD_TOKEN_SHA256_RAW: "raw-token" };
    expect((await upload(body(), "raw-token", broken)).status).toBe(401);
  });
});

describe("refused files", () => {
  const png = () => fixture("before.png");
  const text = (value: string) => new TextEncoder().encode(value);
  const ftyp = (brand: string) => text(`\0\0\0\x18ftyp${brand}\0\0\0\0`);

  it.each([
    ["HTML", text("<!doctype html><script>alert(1)</script>"), "page.html", "text/html"],
    ["HTML named .png", text("<!doctype html><p>hi</p>"), "page.png", "image/png"],
    ["SVG", text('<svg xmlns="http://www.w3.org/2000/svg"/>'), "a.svg", "image/svg+xml"],
    ["PNG bytes declared as JPEG", png(), "a.png", "image/jpeg"],
    ["PNG bytes named .jpg", png(), "a.jpg", "image/png"],
    ["PNG bytes named .html", png(), "a.html", "image/png"],
    ["PNG bytes with nothing declared", png(), "capture", "application/octet-stream"],
    ["a RIFF file that is not WebP", text("RIFF\0\0\0\0WAVEfmt "), "a.webp", "image/webp"],
    ["HEIC", ftyp("heic"), "a.mp4", "video/mp4"],
    ["AVIF", ftyp("avif"), "a.mp4", "video/mp4"],
    ["QuickTime", ftyp("qt  "), "a.mp4", "video/mp4"],
    ["a file shorter than any signature", text("GIF"), "a.gif", "image/gif"],
  ])("refuses %s", async (_name, bytes, name, type) => {
    expect(await refusal(await upload(formOf(bytes, name, type)))).toEqual([415, "unsupported_media"]);
    expect(await objectCount()).toBe(0);
  });
});

describe("malformed requests", () => {
  const png = () => new File([fixture("before.png")], "a.png", { type: "image/png" });
  const form = (...parts: [string, File | string][]) => {
    const data = new FormData();
    for (const [name, value] of parts) data.append(name, value as File);
    return data;
  };
  const raw = (body: string, type: string) => new Response(body, { headers: { "Content-Type": type } });

  it.each([
    ["two files", () => form(["file", png()], ["file", png()])],
    ["an extra field", () => form(["file", png()], ["note", "hi"])],
    ["another field name", () => form(["image", png()])],
    ["text in place of a file", () => form(["file", "hello"])],
    ["no parts", () => form()],
    ["an empty file", () => formOf("", "a.png", "image/png")],
  ])("refuses %s", async (_name, body) => {
    expect(await refusal(await upload(body()))).toEqual([400, "malformed_request"]);
    expect(await objectCount()).toBe(0);
  });

  it.each([
    ["a JSON body", raw("{}", "application/json")],
    ["no boundary", raw("x", "multipart/form-data")],
    ["a body that is not multipart", raw("garbage", "multipart/form-data; boundary=b")],
    [
      "a body cut off before its closing boundary",
      raw(
        '--b\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n\x89PNG',
        "multipart/form-data; boundary=b",
      ),
    ],
  ])("refuses %s", async (_name, { body, headers }) => {
    const response = await send("/upload", {
      method: "POST",
      headers: { ...auth(), "Content-Type": headers.get("Content-Type")! },
      body,
    });
    expect(await refusal(response)).toEqual([400, "malformed_request"]);
    expect(await objectCount()).toBe(0);
  });

  it("refuses a missing body", async () => {
    expect(await refusal(await send("/upload", { method: "POST", headers: auth() }))).toEqual([400, "malformed_request"]);
  });
});

describe("oversized uploads", () => {
  it("refuses a file one byte over 25 MiB", async () => {
    const response = await upload(formOf(pngOfSize(25 * MIB + 1), "big.png", "image/png"));
    expect(await refusal(response)).toEqual([413, "too_large"]);
    expect(await objectCount()).toBe(0);
  });

  it("refuses a large Content-Length without reading the body", async () => {
    const pull = vi.fn();
    const response = await send("/upload", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "multipart/form-data; boundary=b", "Content-Length": String(26 * MIB) },
      body: new ReadableStream({ pull }, { highWaterMark: 0 }),
    });
    expect(await refusal(response)).toEqual([413, "too_large"]);
    expect(pull).not.toHaveBeenCalled();
  });

  it("stops reading a body with no Content-Length soon after the limit", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += MIB;
        controller.enqueue(new Uint8Array(MIB));
      },
    });
    const response = await send("/upload", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "multipart/form-data; boundary=b" },
      body: endless,
    });
    expect(await refusal(response)).toEqual([413, "too_large"]);
    expect(sent).toBeLessThan(30 * MIB);
    expect(await objectCount()).toBe(0);
  });
});

describe("storage failures", () => {
  const body = () => formOf(fixture("before.png"), "before.png", "image/png");

  it("answers 503, leaves nothing behind and logs no detail", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      ...env,
      ASSETS: { put: () => Promise.reject(new Error("put a/secret-key.png failed")) } as unknown as R2Bucket,
    };
    expect(await refusal(await upload(body(), "alpha-token", broken))).toEqual([503, "storage_unavailable"]);
    expect(await objectCount()).toBe(0);
    expect(log.mock.calls).toEqual([['{"event":"failure","step":"put","error":"Error"}']]);
  });

  it("refuses the upload when the quota can't be counted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      ...env,
      QUOTA: { idFromName: () => "", get: () => ({ take: () => Promise.reject(new Error("down")) }) } as unknown as Env["QUOTA"],
    };
    expect(await refusal(await upload(body(), "alpha-token", broken))).toEqual([503, "storage_unavailable"]);
    expect(await objectCount()).toBe(0);
  });

  it.each([
    ["no limits", { UPLOAD_LIMITS: {} }],
    ["a missing number", { UPLOAD_LIMITS: { default: { uploadsPerDay: 5 } } }],
    ["a broken origin", { ASSET_ORIGIN: "exhibit.example.com" }],
  ])("stores nothing when the config has %s", async (_name, change) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { ...env, ...change } as Env;
    expect(await refusal(await upload(body(), "alpha-token", broken))).toEqual([500, "internal_error"]);
    expect(await objectCount()).toBe(0);
  });
});
