import type { operations } from "./api.gen";
import { ApiError, logFailure } from "./errors";
import { type Recorder, writeMetrics } from "./metrics";
import { readAsset } from "./read";
import { uploadAsset } from "./upload";

export { UploadQuota } from "./quota";

type Handler = (request: Request, env: Env, record: Recorder, assetName: string) => Promise<Response>;

// One handler per operation in api/openapi.yaml: adding one there fails to compile here.
const handlers: Record<keyof operations, Handler> = {
  uploadAsset,
  readAsset: (request, env, _record, name) => readAsset(request, env, name),
  headAsset: (request, env, _record, name) => readAsset(request, env, name),
};

export default {
  async fetch(request, env): Promise<Response> {
    const record: Recorder = { operation: "none", token: "", outcome: "ok", status: 0, storedBytes: 0 };
    let response: Response;
    try {
      const { operation, assetName } = route(request);
      record.operation = operation;
      response = await handlers[operation](request, env, record, assetName);
    } catch (error) {
      if (!(error instanceof ApiError)) logFailure("handler", error);
      const refusal = error instanceof ApiError ? error : new ApiError("internal_error");
      record.outcome = refusal.code;
      response = refusal.toResponse();
    }
    record.status = response.status;
    writeMetrics(env, record);
    return response;
  },
} satisfies ExportedHandler<Env>;

function route(request: Request): { operation: keyof operations; assetName: string } {
  const { pathname } = new URL(request.url);
  if (pathname === "/upload") {
    if (request.method === "POST") return { operation: "uploadAsset", assetName: "" };
    throw new ApiError("method_not_allowed", { Allow: "POST" });
  }
  const assetName = /^\/a\/([0-9a-f]{32}\.(?:png|jpg|webp|gif|mp4))$/.exec(pathname)?.[1];
  if (assetName === undefined) throw new ApiError("not_found");
  if (request.method === "GET") return { operation: "readAsset", assetName };
  if (request.method === "HEAD") return { operation: "headAsset", assetName };
  throw new ApiError("method_not_allowed", { Allow: "GET, HEAD" });
}
