/**
 * Entry shape and archive access shared by the Node and browser entry points.
 * Query code reads packages only through {@link ZipSource} or {@link ZipSourceSync}.
 */

/** Extra Field 0x014F attributes, formatted for APIs and the UI. */
export type OriginApiFields = {
  originUri?: string;
  /** ZIP CRC-32 of original bytes as 8 lowercase hex digits. */
  originCrc32?: string;
  originSize?: number;
  /** Original mtime as Unix seconds UTC. */
  originMtime?: number;
  /** ISO-8601 UTC expansion of `originMtime`. */
  originMtimeUtc?: string;
  originSha256?: string;
};

/** One central-directory entry, as both entry points list it. */
export type WikiEntry = {
  name: string;
  /** APPNOTE compression method (0 = store, 8 = deflate, 93 = zstd). */
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  crc32: number;
  /** MS-DOS modification time (central directory). */
  dosTime: number;
  /** MS-DOS modification date (central directory). */
  dosDate: number;
  localHeaderOffset: number;
} & OriginApiFields;

/** Async package reader (browser). Reads verify size, then 0x014E SHA-256 or else CRC-32. */
export interface ZipSource {
  entries(): readonly WikiEntry[];
  readBytes(name: string): Promise<Uint8Array>;
  readText(name: string): Promise<string>;
}

/** Sync package reader (Node). Reads verify size, then 0x014E SHA-256 or else CRC-32. */
export interface ZipSourceSync {
  entries(): readonly WikiEntry[];
  readBytesSync(name: string): Uint8Array;
  readTextSync(name: string): string;
}

/** Locator fields as NeoZipKit's `parseOriginFromExtra` returns them. */
export type OriginLocatorLike = {
  uri?: string;
  crc32?: number;
  size?: number;
  mtime?: number;
  sha256?: string | Uint8Array;
};

function hexOf(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** ZIP CRC-32 as 8 lowercase hex digits (no `0x` prefix). */
export function crc32Hex(n: number): string {
  return (n >>> 0).toString(16).padStart(8, "0");
}

/** Expand Unix seconds to ISO-8601 UTC without milliseconds. */
export function unixSecondsIso(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Map a kit 0x014F locator onto flat API fields. */
export function originLocatorToApiFields(
  loc: OriginLocatorLike | null | undefined,
): OriginApiFields {
  if (!loc) return {};
  let sha: string | undefined;
  if (typeof loc.sha256 === "string") sha = loc.sha256.toLowerCase();
  else if (loc.sha256 && loc.sha256.byteLength === 32) sha = hexOf(loc.sha256);
  return {
    ...(loc.uri ? { originUri: loc.uri } : {}),
    ...(loc.crc32 !== undefined ? { originCrc32: crc32Hex(loc.crc32) } : {}),
    ...(loc.size !== undefined ? { originSize: loc.size } : {}),
    ...(loc.mtime !== undefined
      ? { originMtime: loc.mtime, originMtimeUtc: unixSecondsIso(loc.mtime) }
      : {}),
    ...(sha ? { originSha256: sha } : {}),
  };
}

/** True when an entry carries any 0x014F attribute. */
export function entryHasOrigin(e: OriginApiFields): boolean {
  return (
    e.originUri !== undefined ||
    e.originCrc32 !== undefined ||
    e.originSize !== undefined ||
    e.originMtime !== undefined ||
    e.originSha256 !== undefined
  );
}

/** Decode MS-DOS date/time to Unix seconds (local wall clock). */
export function dosDateTimeToUnixSeconds(dosTime: number, dosDate: number): number {
  const year = 1980 + ((dosDate >> 9) & 0x7f);
  const month = (dosDate >> 5) & 0x0f;
  const day = dosDate & 0x1f;
  const hours = (dosTime >> 11) & 0x1f;
  const minutes = (dosTime >> 5) & 0x3f;
  const seconds = (dosTime & 0x1f) * 2;
  if (month < 1 || month > 12 || day < 1 || day > 31) return 0;
  const ms = new Date(year, month - 1, day, hours, minutes, seconds).getTime();
  if (Number.isNaN(ms)) return 0;
  return Math.floor(ms / 1000);
}

/** Decode UTF-8 bytes from a package entry. */
export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}
