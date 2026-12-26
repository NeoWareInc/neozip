/**
 * Synchronous inflate for Node readers (store, raw deflate, native zstd).
 */

import { inflateRawSync } from 'zlib';
import { stripLegacyZstdPadding } from '../core/legacyZstdPadding';
import { decompressSync } from './ZstdNode';

/** `expectedSize` (central-directory size) lets legacy Zstandard padding be removed. */
export function inflateZipPayloadSync(
  method: number,
  compressed: Buffer,
  expectedSize?: number
): Buffer {
  if (method === 0) {
    return Buffer.from(compressed);
  }
  if (method === 8) {
    return inflateRawSync(compressed);
  }
  if (method === 93) {
    const out = decompressSync(compressed);
    return expectedSize === undefined ? out : stripLegacyZstdPadding(out, expectedSize);
  }
  throw new Error(`unsupported compression method ${method}`);
}
