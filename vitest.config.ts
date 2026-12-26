import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const fixtures = Object.fromEntries(
  readdirSync("test/fixtures").map((name) => [name, readFileSync(`test/fixtures/${name}`, "base64")]),
);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export default defineConfig({
  // The review gate's tests in .github/scripts run under node --test instead.
  test: { include: ["test/**/*.test.ts"] },
  plugins: [
    cloudflareTest({
      // The local environment of wrangler.jsonc: simulated R2 and Durable
      // Objects in this process, nothing on Cloudflare.
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_FIXTURES: fixtures,
          UPLOAD_TOKEN_SHA256_ALPHA: sha256("alpha-token"),
          UPLOAD_TOKEN_SHA256_BETA: sha256("beta-token"),
          UPLOAD_TOKEN_SHA256_SMALL: sha256("small-token"),
          UPLOAD_LIMITS: {
            default: { uploadsPerDay: 1000, bytesPerDay: 1024 ** 3 },
            SMALL: { uploadsPerDay: 3, bytesPerDay: 25_000 },
          },
        },
      },
    }),
  ],
});
