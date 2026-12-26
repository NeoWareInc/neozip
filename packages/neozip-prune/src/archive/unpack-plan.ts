/**
 * Plan which Deflate/Flate members can be unpacked into the solid pack
 * (matchMode 0x04): zlib-exact first, then preflate, with S8 guardrails.
 */

import { crc32 as zlibCrc32, inflateRawSync } from 'zlib';
import {
  checkCompressedSize,
  checkInflatedSize,
  matchRawDeflate,
  preflateAvailable,
  preflateDecode,
  resolveGuardrails,
  timedOut,
  type GuardrailLimits,
  type PreflatePool,
} from '../flate';
import { FLATE_INLINE_MAX } from '../pdf/flate';
import type { FlatePiece } from './manifest';
import { FlateChunkStore, solidClassFor } from './flate-pack';
import type { PartLayout, LayoutPart } from './layout';
import { KIND_PREFLATE, KIND_ZLIB_EXACT } from './nzp1';

export interface UnpackedCut {
  /** Byte range of the compressed member payload in the container file. */
  dataStart: number;
  dataEnd: number;
  name: string;
  type: LayoutPart['type'];
  method: number;
  kind: typeof KIND_ZLIB_EXACT | typeof KIND_PREFLATE;
  presetId?: number;
  reconBlob?: Buffer;
  pieces: FlatePiece[];
  compressedSize: number;
  uncompressedSize: number;
  /** CRC-32 of the original compressed bytes (ZIP) or raw deflate (PDF cut). */
  crc32: number;
  duplicatePieces: number;
  duplicateBytes: number;
  /** For PDF zlib streams: leave the 2-byte header and Adler trailer in the skeleton. */
  zlibHeader?: boolean;
}

function piecesFor(
  type: LayoutPart['type'],
  name: string,
  inflated: Buffer,
  store: FlateChunkStore
): { pieces: FlatePiece[]; duplicatePieces: number; duplicateBytes: number } | null {
  const pieces: FlatePiece[] = [];
  let duplicatePieces = 0;
  let duplicateBytes = 0;
  let packed = false;
  if (inflated.length < FLATE_INLINE_MAX) {
    if (inflated.length > 0) pieces.push({ inline: Buffer.from(inflated) });
    return null;
  }
  const added = store.add(inflated, {
    className: solidClassFor(type, name),
    sortKey: `${type}:${name.toLowerCase()}`,
  });
  pieces.push({ id: added.id });
  packed = true;
  if (!added.fresh) {
    duplicatePieces++;
    duplicateBytes += inflated.length;
  }
  return packed ? { pieces, duplicatePieces, duplicateBytes } : null;
}

function tryUnpackRaw(
  rawDeflate: Buffer,
  limits: GuardrailLimits,
  pool: PreflatePool | null
):
  | { kind: typeof KIND_ZLIB_EXACT; presetId: number; inflated: Buffer }
  | { kind: typeof KIND_PREFLATE; reconBlob: Buffer; inflated: Buffer }
  | null {
  const sizeBad = checkCompressedSize(rawDeflate.length, limits);
  if (sizeBad) return null;
  const started = Date.now();
  const exact = matchRawDeflate(rawDeflate);
  if (exact) {
    const ratio = checkInflatedSize(rawDeflate.length, exact.inflated.length, limits);
    if (ratio) return null;
    return { kind: KIND_ZLIB_EXACT, presetId: exact.presetId, inflated: exact.inflated };
  }
  if (timedOut(started, limits)) return null;
  if (!preflateAvailable() && !pool) return null;
  try {
    // Sync path; pool is used by callers that pre-decode in parallel.
    const decoded = preflateDecode(rawDeflate, limits);
    return { kind: KIND_PREFLATE, reconBlob: decoded.reconBlob, inflated: decoded.inflated };
  } catch {
    return null;
  }
}

/**
 * Plan unpacked cuts for a ZIP container. Only method-8 members are candidates.
 * Stored (method 0) members stay on the PART_CRC32 path.
 */
export function planZipUnpack(
  fileData: Buffer,
  layout: PartLayout,
  store: FlateChunkStore,
  limits: GuardrailLimits,
  pool: PreflatePool | null = null
): UnpackedCut[] {
  const cuts: UnpackedCut[] = [];
  for (const part of layout.parts) {
    if (part.method !== 8) continue;
    if (part.compressedSize <= 0) continue;
    const raw = fileData.subarray(part.dataStart, part.dataEnd);
    if (raw.length !== part.compressedSize) continue;
    let inflatedCheck: Buffer;
    try {
      inflatedCheck = inflateRawSync(raw);
    } catch {
      continue;
    }
    if (part.size > 0 && inflatedCheck.length !== part.size) continue;
    const ratio = checkInflatedSize(raw.length, inflatedCheck.length, limits);
    if (ratio) continue;

    const unpacked = tryUnpackRaw(raw, limits, pool);
    if (!unpacked) continue;
    // Create-time round-trip already done inside match/preflateDecode.
    const planned = piecesFor(part.type, part.name, unpacked.inflated, store);
    if (!planned) continue;
    cuts.push({
      dataStart: part.dataStart,
      dataEnd: part.dataEnd,
      name: part.name,
      type: part.type,
      method: part.method,
      kind: unpacked.kind,
      presetId: unpacked.kind === KIND_ZLIB_EXACT ? unpacked.presetId : undefined,
      reconBlob: unpacked.kind === KIND_PREFLATE ? unpacked.reconBlob : undefined,
      pieces: planned.pieces,
      compressedSize: raw.length,
      uncompressedSize: unpacked.inflated.length,
      // CRC of the compressed payload (rebuilt bytes must match on restore).
      crc32: zlibCrc32(raw) >>> 0,
      duplicatePieces: planned.duplicatePieces,
      duplicateBytes: planned.duplicateBytes,
    });
  }
  return cuts;
}

export { resolveGuardrails, zlibCrc32 };
