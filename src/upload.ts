import type { components } from "./api.gen";
import { ApiError, storage } from "./errors";
import { toHex } from "./hex";
import { declarationMatches, extensionOf, sniff } from "./media";
import type { Recorder } from "./metrics";
import { charge } from "./quota";
import { authenticate } from "./tokens";

const MAX_FILE_BYTES = 25 * 1024 * 1024;
// Room for the multipart boundary lines and part headers around the file.
const MAX_BODY_BYTES = MAX_FILE_BYTES + 16 * 1024;

export async function uploadAsset(request: Request, env: Env, record: Recorder): Promise<Response> {
  const token = await authenticate(request, env);
  if (token === undefined) throw new ApiError("unauthorized", { "WWW-Authenticate": "Bearer" });
  record.token = token;

  // Counted before the body is read, so a client looping on bad uploads runs out too.
  await charge(env, token, { uploads: 1 });

  const file = await readOneFile(request);
  const type = sniff(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (type === undefined || !declarationMatches(type, file.type, file.name)) {
    throw new ApiError("unsupported_media");
  }

  // Built before anything is stored: a bad ASSET_ORIGIN then leaves no object behind.
  const key = `a/${toHex(crypto.getRandomValues(new Uint8Array(16)))}.${extensionOf(type)}`;
  const url = new URL(key, env.ASSET_ORIGIN).href;

  // Not refunded if the write below fails: the bytes may have been stored anyway.
  await charge(env, token, { bytes: file.size });

  const stored = await storage("put", () =>
    env.ASSETS.put(key, file, {
      // Create-only: an existing key makes this return null and write nothing.
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: type },
    }),
  );
  if (stored === null) throw new ApiError("storage_unavailable");

  record.storedBytes = file.size;
  const asset: components["schemas"]["Asset"] = { url, type, size: file.size };
  return Response.json(asset, { status: 201, headers: { "Cache-Control": "no-store" } });
}

async function readOneFile(request: Request): Promise<File> {
  const contentType = request.headers.get("Content-Type") ?? "";
  if (request.body === null || !/^multipart\/form-data\s*;/i.test(contentType)) {
    throw new ApiError("malformed_request");
  }
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) throw new ApiError("too_large");

  // A chunked request has no Content-Length, so count what arrives as well.
  let received = 0;
  const counted = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > MAX_BODY_BYTES) controller.error(new Error("body too large"));
        else controller.enqueue(chunk);
      },
    }),
  );

  let form: FormData;
  try {
    form = await new Response(counted, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new ApiError(received > MAX_BODY_BYTES ? "too_large" : "malformed_request");
  }

  const parts = [...form.entries()];
  const [name, file] = parts[0] ?? [];
  if (parts.length !== 1 || name !== "file" || !(file instanceof File) || file.size === 0) {
    throw new ApiError("malformed_request");
  }
  if (file.size > MAX_FILE_BYTES) throw new ApiError("too_large");
  return file;
}
