import { ApiError, storage } from "./errors";
import { typeOfExtension } from "./media";

/**
 * Serves GET and HEAD for one asset. `name` has passed the router's pattern, so
 * the extension is known and the key can only name an object under `a/`.
 */
export async function readAsset(request: Request, env: Env, name: string): Promise<Response> {
  const key = `a/${name}`;
  const isHead = request.method === "HEAD";
  const rangeHeader = isHead ? null : request.headers.get("Range");
  const ifNoneMatch = request.headers.get("If-None-Match");

  // Only a request that may not need the whole file pays for a second read.
  if (isHead || rangeHeader !== null || ifNoneMatch !== null) {
    const object = await storage("head", () => env.ASSETS.head(key));
    if (object === null) throw new ApiError("not_found");
    const headers = assetHeaders(object, name);

    if (ifNoneMatch !== null && etagListed(ifNoneMatch, object.httpEtag)) {
      headers.delete("Content-Length");
      return new Response(null, { status: 304, headers });
    }
    if (isHead) return new Response(null, { headers });

    const ifRange = request.headers.get("If-Range");
    const range = ifRange === null || ifRange === object.httpEtag ? parseRange(rangeHeader, object.size) : undefined;
    if (range === "unsatisfiable") {
      throw new ApiError("range_not_satisfiable", { "Content-Range": `bytes */${object.size}` });
    }
    if (range !== undefined) {
      const part = await storage("get", () => env.ASSETS.get(key, { range }));
      if (part === null) throw new ApiError("not_found");
      const end = range.offset + range.length - 1;
      headers.set("Content-Length", String(range.length));
      headers.set("Content-Range", `bytes ${range.offset}-${end}/${object.size}`);
      return new Response(part.body, { status: 206, headers });
    }
  }

  const object = await storage("get", () => env.ASSETS.get(key));
  if (object === null) throw new ApiError("not_found");
  return new Response(object.body, { headers: assetHeaders(object, name) });
}

function assetHeaders(object: R2Object, name: string): Headers {
  return new Headers({
    // From the key, which only an upload that passed the checks creates, never from stored metadata.
    "Content-Type": typeOfExtension(name.split(".")[1]!)!,
    "Content-Length": String(object.size),
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    ETag: object.httpEtag,
    // The bytes never change, but an operator can remove them: a day bounds how
    // long a cache that honours this keeps a removed asset (docs/decisions/0004).
    "Cache-Control": "public, max-age=86400",
  });
}

function etagListed(header: string, etag: string): boolean {
  return header.split(",").some((entry) => {
    const candidate = entry.trim();
    return candidate === "*" || candidate.replace(/^W\//, "") === etag;
  });
}

/** One byte range, clamped to the file. Undefined for a header HTTP says to ignore: several ranges, or one that makes no sense. */
function parseRange(header: string | null, size: number): { offset: number; length: number } | "unsatisfiable" | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? "");
  if (match === null || (match[1] === "" && match[2] === "")) return undefined;
  if (match[1] === "") {
    const length = Math.min(Number(match[2]), size);
    return length === 0 ? "unsatisfiable" : { offset: size - length, length };
  }
  const offset = Number(match[1]);
  const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (match[2] !== "" && Number(match[2]) < offset) return undefined;
  return offset >= size ? "unsatisfiable" : { offset, length: end - offset + 1 };
}
