import { toHex } from "./hex";

// Each upload token is one Worker secret, UPLOAD_TOKEN_SHA256_<NAME>, holding the
// token's SHA-256 in hex. Deleting that one secret revokes that one token, and
// the service never holds a token it could leak. SHA-256 with no salt or
// stretching is enough only because tokens are 32 random bytes
// (scripts/issue-token.sh): never store the hash of a chosen password here.
const PREFIX = "UPLOAD_TOKEN_SHA256_";

/** The name of the token the request carries, or undefined when it carries no live one. */
export async function authenticate(request: Request, env: object): Promise<string | undefined> {
  const token = /^Bearer ([\x21-\x7e]+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (token === undefined) return undefined;

  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  const presented = encoder.encode(toHex(new Uint8Array(digest)));
  let name: string | undefined;
  // Checks every token rather than stopping at a match, so timing doesn't say which matched.
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith(PREFIX) || typeof value !== "string") continue;
    const hash = value.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) continue;
    if (crypto.subtle.timingSafeEqual(presented, encoder.encode(hash))) name = key.slice(PREFIX.length);
  }
  return name;
}
