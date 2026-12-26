/** Zero bytes that NeoZip builds before 1.0.2 appended to the input of every Zstandard frame. */
export const LEGACY_ZSTD_PADDING = 18;

/**
 * Drop the padding of a legacy Zstandard entry: output of exactly `expectedSize + 18`
 * bytes that ends in 18 zero bytes (NEOZIP_APPNOTE §9.9). Other output is returned
 * unchanged. The caller still verifies the size and digest of the result.
 */
export function stripLegacyZstdPadding<T extends Uint8Array>(decoded: T, expectedSize: number): T {
  if (decoded.length !== expectedSize + LEGACY_ZSTD_PADDING) return decoded;
  for (let i = expectedSize; i < decoded.length; i++) {
    if (decoded[i] !== 0) return decoded;
  }
  return decoded.subarray(0, expectedSize) as T;
}
