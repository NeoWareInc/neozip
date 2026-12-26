/**
 * Native zstd (Node zlib) requirements for neozip-mcp.
 * neozipkit 1.0+ removed WASM zstd; Node streaming uses zlib.createZstd*.
 */

import * as zlib from "node:zlib";

const MIN_MAJOR = 22;
const MIN_MINOR = 15;

export function parseNodeVersion(
  version: string = process.version
): { major: number; minor: number; patch: number } {
  const m = /^v(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) {
    return { major: 0, minor: 0, patch: 0 };
  }
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/** True when Node zlib exposes createZstdCompress / createZstdDecompress. */
export function isNativeZstdRuntimeAvailable(): boolean {
  return (
    typeof (zlib as { createZstdCompress?: unknown }).createZstdCompress ===
      "function" &&
    typeof (zlib as { createZstdDecompress?: unknown }).createZstdDecompress ===
      "function"
  );
}

export function nodeSupportsNativeZstd(
  version: string = process.version
): boolean {
  const { major, minor } = parseNodeVersion(version);
  if (major > MIN_MAJOR) return true;
  if (major === MIN_MAJOR && minor >= MIN_MINOR) return true;
  return isNativeZstdRuntimeAvailable();
}

export function assertNativeZstdAvailable(context: string): void {
  if (nodeSupportsNativeZstd()) {
    return;
  }
  throw new Error(
    `${context} requires Node.js >= ${MIN_MAJOR}.${MIN_MINOR} ` +
      `(with zlib.createZstdCompress / createZstdDecompress). Current: ${process.version}. ` +
      `Upgrade Node, or use method "deflate" / "store".`
  );
}

/** ZIP method 93 (zstd), including under WinZip AES method 99. */
export function entryUsesZstd(entry: {
  cmpMethod?: number;
  realCmpMethod?: number;
}): boolean {
  const method =
    entry.cmpMethod === 99 && (entry.realCmpMethod ?? -1) >= 0
      ? entry.realCmpMethod
      : entry.cmpMethod;
  return method === 93;
}

export function archiveHasZstdEntries(
  entries: Array<{ cmpMethod?: number; realCmpMethod?: number }>
): boolean {
  return entries.some(entryUsesZstd);
}

export const NATIVE_ZSTD_MIN_NODE = `${MIN_MAJOR}.${MIN_MINOR}`;
