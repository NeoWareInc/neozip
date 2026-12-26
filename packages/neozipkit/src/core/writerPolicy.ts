// ======================================
//  writerPolicy.ts — choices every kit writer makes the same way
// ======================================

import type ZipEntry from './ZipEntry';
import type { CompressOptions } from './ZipCompress';
import { CMP_METHOD } from './constants/Headers';
import { isMetaInfPath } from './constants/MetaPaths';

/** Zstandard entries smaller than this are stored: a frame would not make them smaller. */
export const ZSTD_MIN_SIZE = 100;

/**
 * Compression method for an entry of `size` bytes: Store at level 0, Zstandard when
 * `useZstd` is set (Store below {@link ZSTD_MIN_SIZE}), otherwise Deflate.
 */
export function selectCompressionMethod(options: CompressOptions | undefined, size: number): number {
  if (options?.level === 0) return CMP_METHOD.STORED;
  if (options?.useZstd) return size < ZSTD_MIN_SIZE ? CMP_METHOD.STORED : CMP_METHOD.ZSTD;
  return CMP_METHOD.DEFLATED;
}

/**
 * Options that apply to `entry`. `META-INF/**` is package metadata and is never
 * encrypted (NEOZIP_APPNOTE §1.1 rule 2), so the password is dropped for it.
 */
export function optionsForEntry(
  entry: ZipEntry,
  options: CompressOptions | undefined
): CompressOptions | undefined {
  if (!options?.password || !isMetaInfPath(entry.filename)) return options;
  return { ...options, password: undefined, encryptionMethod: undefined };
}
