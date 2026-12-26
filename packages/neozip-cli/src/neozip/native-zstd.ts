/**
 * Native zstd (Node zlib) requirements for NeoZip CLI.
 * Browser WASM zstd was removed from neozipkit; CLI always uses Node native streaming.
 */

const MIN_MAJOR = 22;
const MIN_MINOR = 15;

export function parseNodeVersion(version: string = process.version): { major: number; minor: number; patch: number } {
  const m = /^v(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) {
    return { major: 0, minor: 0, patch: 0 };
  }
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/** True when Node zlib exposes createZstdCompress / createZstdDecompress. */
export function isNativeZstdRuntimeAvailable(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const zlib = require('zlib') as typeof import('zlib');
    return (
      typeof zlib.createZstdCompress === 'function' &&
      typeof zlib.createZstdDecompress === 'function'
    );
  } catch {
    return false;
  }
}

export function nodeSupportsNativeZstd(version: string = process.version): boolean {
  const { major, minor } = parseNodeVersion(version);
  if (major > MIN_MAJOR) return true;
  if (major === MIN_MAJOR && minor >= MIN_MINOR) return true;
  // Also accept runtimes that already expose the APIs (e.g. some 23.x / backports).
  return isNativeZstdRuntimeAvailable();
}

export function assertNativeZstdForCompression(compression: string | undefined): void {
  const alg = (compression || 'zstd').toLowerCase();
  if (alg !== 'zstd') {
    return;
  }
  if (nodeSupportsNativeZstd()) {
    return;
  }
  const msg =
    `Zstd compression requires Node.js >= ${MIN_MAJOR}.${MIN_MINOR} ` +
    `(with zlib.createZstdCompress). Current: ${process.version}. ` +
    `Upgrade Node, or use --compression deflate / --legacy.`;
  throw new Error(msg);
}

export const NATIVE_ZSTD_MIN_NODE = `${MIN_MAJOR}.${MIN_MINOR}`;
