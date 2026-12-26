import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import { env, fixture, formOf, objectCount, refusal, send, upload } from "./helpers";

// vitest.config.ts gives the SMALL token 3 uploads and 25,000 bytes a day.
const DAY_MS = 86_400_000;
const png = () => formOf(fixture("before.png"), "a.png", "image/png"); // 10,787 bytes
const webp = () => formOf(fixture("picture.webp"), "a.webp", "image/webp"); // 4,080 bytes

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

it("refuses an upload past the daily count, with the seconds to the reset", async () => {
  for (let i = 0; i < 3; i++) expect((await upload(webp(), "small-token")).status).toBe(201);
  const refused = await upload(webp(), "small-token");
  const wait = Number(refused.headers.get("Retry-After"));
  const untilMidnight = (DAY_MS - (Date.now() % DAY_MS)) / 1000;
  expect(Math.abs(wait - untilMidnight)).toBeLessThan(5);
  expect(await refusal(refused)).toEqual([429, "quota_exceeded"]);
  expect(await objectCount()).toBe(3);
  expect((await upload(webp(), "alpha-token")).status).toBe(201);
});

it("refuses an upload past the daily bytes, and stores nothing", async () => {
  expect((await upload(png(), "small-token")).status).toBe(201);
  expect((await upload(png(), "small-token")).status).toBe(201);
  expect(await refusal(await upload(png(), "small-token"))).toEqual([429, "quota_exceeded"]);
  expect(await objectCount()).toBe(2);
});

it("counts refused files, so a loop of bad uploads runs out", async () => {
  for (let i = 0; i < 3; i++) expect((await upload(formOf("junk", "a.png"), "small-token")).status).toBe(415);
  expect((await upload(webp(), "small-token")).status).toBe(429);
});

it("lets no more than the limit through when uploads race", async () => {
  const statuses = await Promise.all(Array.from({ length: 10 }, async () => (await upload(webp(), "small-token")).status));
  expect(statuses.filter((status) => status === 201)).toHaveLength(3);
  expect(statuses.filter((status) => status === 429)).toHaveLength(7);
  expect(await objectCount()).toBe(3);
});

it("starts again the next UTC day", async () => {
  for (let i = 0; i < 4; i++) await upload(webp(), "small-token");
  await runInDurableObject(env.QUOTA.get(env.QUOTA.idFromName("SMALL")), async (_object, state) => {
    const usage = (await state.storage.get<{ day: number; uploads: number }>("usage"))!;
    expect(usage.uploads).toBe(3);
    await state.storage.put("usage", { ...usage, day: usage.day - 1 });
  });
  expect((await upload(webp(), "small-token")).status).toBe(201);
});

it("records what happened and nothing that identifies an asset or a token's value", async () => {
  const points: AnalyticsEngineDataPoint[] = [];
  const counted = { ...env, METRICS: { writeDataPoint: (point: AnalyticsEngineDataPoint) => points.push(point) } } as unknown as Env;
  const { url } = await (await upload(webp(), "alpha-token", counted)).json<{ url: string }>();
  await send(url, {}, counted);
  await upload(webp(), "wrong", counted);
  await send("/nope", {}, counted);
  expect(points).toEqual([
    { indexes: ["uploadAsset"], blobs: ["ok", "ALPHA"], doubles: [201, 4080] },
    { indexes: ["readAsset"], blobs: ["ok", ""], doubles: [200, 0] },
    { indexes: ["uploadAsset"], blobs: ["unauthorized", ""], doubles: [401, 0] },
    { indexes: ["none"], blobs: ["not_found", ""], doubles: [404, 0] },
  ]);
});

it("still serves when metrics fail", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const broken = {
    ...env,
    METRICS: {
      writeDataPoint: () => {
        throw new Error("down");
      },
    },
  } as unknown as Env;
  expect((await upload(webp(), "alpha-token", broken)).status).toBe(201);
});
