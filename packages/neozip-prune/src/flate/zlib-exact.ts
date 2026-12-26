/**
 * Multi-preset zlib/deflate exact matcher.
 *
 * Real software packages and ODF files are almost always stock zlib. Real
 * Microsoft Office and many PDFs are not. This module tries a small ordered
 * set of (level, memLevel) presets with pinned pako 2.2.0 and returns the
 * first preset that reproduces the original raw deflate bytes.
 */

import { deflateRaw, type DeflateFunctionOptions } from 'pako';
import { inflateRawSync } from 'zlib';

export interface ZlibExactPreset {
  /** Compact id stored in NZP1 v3 kind-1 rows. */
  id: number;
  level: DeflateFunctionOptions['level'];
  windowBits: number;
  memLevel: DeflateFunctionOptions['memLevel'];
  strategy: DeflateFunctionOptions['strategy'];
}

/**
 * Ordered probe list. Level 6 and 9 first (common tool defaults), then the
 * historical PDF Flate preset (level 1, memLevel 8) as id 2 for v2 compat.
 */
export const ZLIB_EXACT_PRESETS: readonly ZlibExactPreset[] = (() => {
  const levels = [6, 9, 1, 5, 4, 7, 8, 3, 2] as const;
  const memLevels = [8, 9] as const;
  const out: ZlibExactPreset[] = [];
  let id = 0;
  for (const level of levels) {
    for (const memLevel of memLevels) {
      out.push({ id: id++, level, windowBits: 15, memLevel, strategy: 0 });
    }
  }
  return out;
})();

/** Preset id that matches the historical PDF Flate pack (level 1, memLevel 8). */
export const FLATE_V2_PRESET_ID = ZLIB_EXACT_PRESETS.find(
  (p) => p.level === 1 && p.memLevel === 8
)!.id;

function asBuffer(view: Uint8Array): Buffer {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
}

function optionsFor(preset: ZlibExactPreset): DeflateFunctionOptions {
  // pako mutates the options object; always pass a fresh copy.
  return {
    level: preset.level,
    windowBits: preset.windowBits,
    memLevel: preset.memLevel,
    strategy: preset.strategy,
  };
}

export function isZlibHeader(cmf: number, flg: number): boolean {
  return (cmf & 0x0f) === 8 && cmf >> 4 <= 7 && ((cmf << 8) | flg) % 31 === 0 && (flg & 0x20) === 0;
}

/** Raw-deflate a buffer with a known preset. */
export function rawDeflateWithPreset(inflated: Uint8Array, presetId: number): Buffer {
  const preset = ZLIB_EXACT_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new RangeError(`unknown zlib-exact preset ${presetId}`);
  return asBuffer(deflateRaw(inflated, optionsFor(preset)));
}

export interface ZlibExactMatch {
  inflated: Buffer;
  /** Length of the raw deflate body that matched. */
  deflateLength: number;
  presetId: number;
  /** True when the input had a 2-byte zlib wrapper (PDF Flate). */
  zlibWrapped: boolean;
}

/**
 * Try every preset until one reproduces `rawDeflate` exactly. `rawDeflate` is
 * the raw deflate body (no zlib header/trailer).
 */
export function matchRawDeflate(rawDeflate: Buffer, inflated?: Buffer): ZlibExactMatch | null {
  let bytes: Buffer;
  if (inflated) {
    bytes = inflated;
  } else {
    try {
      bytes = inflateRawSync(rawDeflate);
    } catch {
      return null;
    }
  }
  if (bytes.length === 0) return null;
  for (const preset of ZLIB_EXACT_PRESETS) {
    const got = asBuffer(deflateRaw(bytes, optionsFor(preset)));
    if (got.length === rawDeflate.length && got.equals(rawDeflate)) {
      return {
        inflated: bytes,
        deflateLength: rawDeflate.length,
        presetId: preset.id,
        zlibWrapped: false,
      };
    }
  }
  return null;
}

/**
 * Inflate a zlib-wrapped stream and accept it only when a preset reproduces
 * the original raw deflate bytes. The 2-byte header and Adler trailer stay
 * outside the cut.
 */
export function matchZlibStream(body: Buffer): ZlibExactMatch | null {
  if (body.length < 3 || !isZlibHeader(body[0], body[1])) return null;
  let inflated: Buffer;
  try {
    inflated = inflateRawSync(body.subarray(2));
  } catch {
    return null;
  }
  if (inflated.length === 0) return null;
  for (const preset of ZLIB_EXACT_PRESETS) {
    const got = asBuffer(deflateRaw(inflated, optionsFor(preset)));
    if (got.length > body.length - 2) continue;
    if (got.equals(body.subarray(2, 2 + got.length))) {
      return {
        inflated,
        deflateLength: got.length,
        presetId: preset.id,
        zlibWrapped: true,
      };
    }
  }
  return null;
}
