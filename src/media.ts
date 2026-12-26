import type { components } from "./api.gen";

export type MediaType = components["schemas"]["MediaType"];

// The canonical extension of each type. It is in every asset's URL and object
// key, so changing one breaks the links already in pull requests.
const EXTENSIONS: Record<MediaType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
};

const TYPES = new Map(Object.entries(EXTENSIONS).map(([type, ext]) => [ext, type as MediaType]));

// ISO base media brands that mean an MP4 a browser plays. The same `ftyp` box
// also opens HEIC, AVIF and QuickTime files, so the box alone proves nothing.
const MP4_BRANDS = new Set([
  "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9",
  "mp41", "mp42", "avc1", "dash", "M4V ", "MSNV",
]);

export const extensionOf = (type: MediaType): string => EXTENSIONS[type];
export const typeOfExtension = (ext: string): MediaType | undefined => TYPES.get(ext);

/** The type a file's first bytes show, or undefined. Needs 12 bytes. */
export function sniff(head: Uint8Array): MediaType | undefined {
  const text = String.fromCharCode(...head.subarray(0, 12));
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (text.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (text.startsWith("GIF87a") || text.startsWith("GIF89a")) return "image/gif";
  if (text.startsWith("RIFF") && text.slice(8) === "WEBP") return "image/webp";
  if (text.slice(4, 8) === "ftyp" && MP4_BRANDS.has(text.slice(8))) return "video/mp4";
  return undefined;
}

/**
 * Whether what the caller declared agrees with the bytes. The part's media type
 * and the file name's extension are both declarations, and each one present must
 * agree. At least one must be: curl sends application/octet-stream for types it
 * doesn't know, WebP and MP4 included, which declares nothing.
 */
export function declarationMatches(type: MediaType, partType: string, fileName: string): boolean {
  const declaredType = partType.split(";")[0]!.trim().toLowerCase();
  const typed = declaredType !== "" && declaredType !== "application/octet-stream";
  if (typed && declaredType !== type) return false;

  const ext = /\.([^./\\]+)$/.exec(fileName)?.[1]?.toLowerCase();
  if (ext === undefined) return typed;
  return TYPES.get(ext === "jpeg" ? "jpg" : ext) === type;
}
