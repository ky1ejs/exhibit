import { DurableObject } from "cloudflare:workers";
import { ApiError, storage } from "./errors";

export interface Limits {
  uploadsPerDay: number;
  bytesPerDay: number;
}

interface Usage {
  day: number;
  uploads: number;
  bytes: number;
}

const DAY_MS = 86_400_000;

/**
 * One token's use of its daily limits. There is one object per token name in
 * the world, and it handles one `take` at a time, so parallel uploads can't
 * pass a limit together. The counts start again at 00:00 UTC.
 */
export class UploadQuota extends DurableObject {
  /** Adds to today's use and returns 0, or adds nothing and returns the seconds until the reset. */
  async take(limits: Limits, uploads: number, bytes: number): Promise<number> {
    const now = Date.now();
    const day = Math.floor(now / DAY_MS);
    const stored = await this.ctx.storage.get<Usage>("usage");
    const used = stored?.day === day ? stored : { day, uploads: 0, bytes: 0 };
    const next = { day, uploads: used.uploads + uploads, bytes: used.bytes + bytes };
    if (next.uploads > limits.uploadsPerDay || next.bytes > limits.bytesPerDay) {
      return Math.ceil(((day + 1) * DAY_MS - now) / 1000);
    }
    await this.ctx.storage.put("usage", next);
    return 0;
  }
}

/** Charges a token, or throws: 429 over its limit, 503 when the count can't be read. An uncounted upload is never let through. */
export async function charge(env: Env, token: string, use: { uploads?: number; bytes?: number }): Promise<void> {
  const limits = limitsFor(env, token);
  const retryAfter = await storage("quota", async () =>
    env.QUOTA.get(env.QUOTA.idFromName(token)).take(limits, use.uploads ?? 0, use.bytes ?? 0),
  );
  if (retryAfter > 0) throw new ApiError("quota_exceeded", { "Retry-After": String(retryAfter) });
}

function limitsFor(env: Env, token: string): Limits {
  const all = env.UPLOAD_LIMITS as Record<string, Limits | undefined>;
  const limits = Object.hasOwn(all, token) ? all[token] : all["default"];
  // A comparison with undefined is always false, so a missing number would mean no limit.
  if (!Number.isFinite(limits?.uploadsPerDay) || !Number.isFinite(limits?.bytesPerDay)) {
    throw new Error("UPLOAD_LIMITS has no usable limits for this token");
  }
  return limits!;
}
