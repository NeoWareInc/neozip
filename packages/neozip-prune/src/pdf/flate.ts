/**
 * PDF Flate helpers. Matching uses the multi-preset zlib-exact path; the
 * historical v2 rebuild path still re-encodes at level 1 / memLevel 8 so
 * archives written before 1.0.0 stay readable.
 */

import { deflate } from 'pako';
import {
  FLATE_V2_PRESET_ID,
  isZlibHeader,
  matchZlibStream,
  rawDeflateWithPreset,
  ZLIB_EXACT_PRESETS,
} from '../flate/zlib-exact';

export { isZlibHeader };

/** Historical PDF Flate preset (level 1, memLevel 8). Kept for v2 NZP1 restore. */
export const FLATE_PRESET = {
  level: 1 as const,
  windowBits: 15,
  memLevel: 8 as const,
  strategy: 0 as const,
};

/** Inflated pieces shorter than this stay in the NZP1 entry instead of the pack. */
export const FLATE_INLINE_MAX = 256;

function asBuffer(view: Uint8Array): Buffer {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
}

function flateOptions(): {
  level: 1;
  windowBits: number;
  memLevel: 8;
  strategy: 0;
} {
  return { ...FLATE_PRESET };
}

/** Zlib-wrapped deflate of `inflated` at {@link FLATE_PRESET}. */
export function encodeZlibStream(inflated: Uint8Array): Buffer {
  return asBuffer(deflate(inflated, flateOptions()));
}

/**
 * Inflate a zlib stream and accept it when any zlib-exact preset reproduces
 * the original raw deflate bytes. Returns the matching `presetId`.
 */
export function verifiedRawDeflate(
  body: Buffer
): { inflated: Buffer; deflateLength: number; presetId: number } | null {
  const match = matchZlibStream(body);
  if (!match) return null;
  return {
    inflated: match.inflated,
    deflateLength: match.deflateLength,
    presetId: match.presetId,
  };
}

/**
 * Rebuild the raw deflate body for a v2 Flate-pack archive (always the
 * historical level-1 preset).
 */
export function rawDeflate(inflated: Uint8Array): Buffer {
  return rawDeflateWithPreset(inflated, FLATE_V2_PRESET_ID);
}

export { rawDeflateWithPreset, FLATE_V2_PRESET_ID, ZLIB_EXACT_PRESETS };
