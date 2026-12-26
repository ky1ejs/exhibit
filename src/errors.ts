import type { components } from "./api.gen";

export type ErrorCode = components["schemas"]["ErrorCode"];
type ErrorBody = components["schemas"]["Error"];

// A code the schema adds fails to compile until it has a row here.
const ERRORS: Record<ErrorCode, { status: number; message: string }> = {
  malformed_request: {
    status: 400,
    message: "Send multipart/form-data with exactly one non-empty file, in a field named file.",
  },
  unauthorized: { status: 401, message: "Send a valid upload token as a bearer token." },
  not_found: { status: 404, message: "Nothing here." },
  method_not_allowed: { status: 405, message: "This path does not take that method." },
  too_large: { status: 413, message: "The file is over 25 MiB." },
  unsupported_media: {
    status: 415,
    message:
      "The bytes, declared type and file extension must agree on one of PNG, JPEG, WebP, GIF or MP4.",
  },
  range_not_satisfiable: { status: 416, message: "The range starts past the end of the file." },
  quota_exceeded: { status: 429, message: "This token's daily limit is spent. It resets at 00:00 UTC." },
  storage_unavailable: { status: 503, message: "Storage is unavailable. Try again." },
  internal_error: { status: 500, message: "The service failed." },
};

/** A refusal the caller sees. Its text is fixed per code, so it can't leak one request's details. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly headers: Record<string, string> = {},
  ) {
    super(code);
  }

  toResponse(): Response {
    const { status, message } = ERRORS[this.code];
    const body: ErrorBody = { error: { code: this.code, message } };
    return Response.json(body, {
      status,
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...this.headers },
    });
  }
}

/** Runs one storage call. A throw becomes a 503, and only the error's class is logged: its message can hold an object key. */
export async function storage<T>(step: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    logFailure(step, error);
    throw new ApiError("storage_unavailable");
  }
}

export function logFailure(step: string, error: unknown): void {
  console.error(JSON.stringify({ event: "failure", step, error: error instanceof Error ? error.name : typeof error }));
}
