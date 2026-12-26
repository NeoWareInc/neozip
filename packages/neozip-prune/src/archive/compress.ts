/**
 * Compression used wherever neozip-prune compresses bytes it owns: plain
 * entries, small skeletons, and the manifest. Shared parts stay as original
 * bytes under method 0xD1 (PRUNE-ITEM),
 * because those bytes are restored into the original document.
 */

import type { Transform } from 'stream';
import {
  constants,
  createDeflateRaw,
  createZstdCompress,
  deflateRawSync,
  zstdCompressSync,
} from 'zlib';

/** ZIP method 8, raw deflate (no zlib wrapper). */
export const METHOD_DEFLATE = 8;
/** NeoZip method 93, zstd. */
export const METHOD_ZSTD = 93;

export type Compression = 'zstd' | 'deflate';

export function isCompression(value: string): value is Compression {
  return value === 'zstd' || value === 'deflate';
}

export function compressionMethod(compression: Compression): number {
  return compression === 'deflate' ? METHOD_DEFLATE : METHOD_ZSTD;
}

/** Level for plain entries when the caller does not set one. */
export function defaultPlainLevel(compression: Compression): number {
  return compression === 'deflate' ? 6 : 7;
}

/** Level for small skeletons and the manifest. */
export function strongLevel(compression: Compression): number {
  return compression === 'deflate' ? 9 : 19;
}

export function assertCompressionLevel(compression: Compression, level: number): void {
  if (!Number.isInteger(level)) {
    throw new Error(`compression level must be an integer, got ${level}`);
  }
  if (compression === 'deflate' && (level < 0 || level > 9)) {
    throw new Error(`deflate level must be 0..9, got ${level}`);
  }
}

export function compressSync(
  data: Buffer,
  compression: Compression,
  level: number,
  opts?: { checksum?: boolean }
): Buffer {
  if (compression === 'deflate') return deflateRawSync(data, { level });
  return zstdCompressSync(data, {
    params: {
      [constants.ZSTD_c_compressionLevel]: level,
      ...(opts?.checksum ? { [constants.ZSTD_c_checksumFlag]: 1 } : {}),
    },
  });
}

export function compressStream(compression: Compression, level: number): Transform {
  if (compression === 'deflate') return createDeflateRaw({ level });
  return createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: level } });
}
