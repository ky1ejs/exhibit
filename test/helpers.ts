import { env as workerEnv } from "cloudflare:workers";
import worker from "../src/index";
import type { components } from "../src/api.gen";

const ORIGIN = "http://localhost:8787";
export const env = workerEnv as Env & { TEST_FIXTURES: Record<string, string>; UPLOAD_TOKEN_SHA256_BETA: string };

export type Asset = components["schemas"]["Asset"];

export function fixture(name: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(env.TEST_FIXTURES[name]!), (char) => char.charCodeAt(0));
}

export function send(path: string, init: RequestInit = {}, withEnv: Env = env): Promise<Response> {
  const url = path.startsWith("http") ? path : ORIGIN + path;
  return worker.fetch(new Request(url, init) as Request<unknown, IncomingRequestCfProperties>, withEnv);
}

export const auth = (token = "alpha-token") => ({ Authorization: `Bearer ${token}` });

export function formOf(bytes: Uint8Array<ArrayBuffer> | string, name: string, type = ""): FormData {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type }));
  return form;
}

export function upload(body: BodyInit, token?: string, withEnv?: Env): Promise<Response> {
  return send("/upload", { method: "POST", headers: auth(token), body }, withEnv);
}

export async function uploadFixture(name: string, type: string): Promise<Asset> {
  const response = await upload(formOf(fixture(name), name, type));
  if (response.status !== 201) throw new Error(`upload got ${response.status}`);
  return response.json();
}

/** The status and code of a refusal, after checking it has the shape every error shares. */
export async function refusal(response: Response): Promise<[number, string]> {
  const body = await response.json<components["schemas"]["Error"]>();
  if (Object.keys(body).join() !== "error" || Object.keys(body.error).sort().join() !== "code,message") {
    throw new Error(`not an error body: ${JSON.stringify(body)}`);
  }
  return [response.status, body.error.code];
}

export async function objectCount(): Promise<number> {
  return (await env.ASSETS.list()).objects.length;
}
