import type { operations } from "./api.gen";
import { type ErrorCode, logFailure } from "./errors";

/** What one request did, filled in as it runs. It has no field for a URL, a key, a file name or a token's value. */
export interface Recorder {
  operation: keyof operations | "none";
  /** The token's name, never the token. */
  token: string;
  outcome: ErrorCode | "ok";
  status: number;
  storedBytes: number;
}

/** Writes one data point. docs/operating.md queries these columns by position, so only ever add to the end. */
export function writeMetrics(env: Env, record: Recorder): void {
  try {
    env.METRICS.writeDataPoint({
      indexes: [record.operation],
      blobs: [record.outcome, record.token],
      doubles: [record.status, record.storedBytes],
    });
  } catch (error) {
    logFailure("metrics", error);
  }
}
