/**
 * Decide which Flate bodies in one PDF can be rebuilt from the shared pack.
 * A body is cut only when zlib-exact or preflate reproduces its raw deflate
 * and at least one inflated piece is large enough to store in the pack.
 */

import { crc32 as zlibCrc32 } from 'zlib';
import type { FlatePiece } from '../archive/manifest';
import { solidClassFor, type FlateChunkStore } from '../archive/flate-pack';
import { KIND_PREFLATE, KIND_ZLIB_EXACT } from '../archive/nzp1';
import { isZlibHeader, preflateAvailable, preflateDecode, preflateReencode } from '../flate';
import type { PrunePartType } from '../zip/classify';
import { fineChunkEnds } from './chunk';
import { FLATE_INLINE_MAX, verifiedRawDeflate } from './flate';
import { isFlateDecode, type PdfPart } from './scan';

const DICT_LOOKBACK = 4096;

export interface FlateCut {
  /** Full stream body, including the zlib wrapper. */
  bodyStart: number;
  bodyEnd: number;
  /** Raw deflate bytes removed from the skeleton. */
  cutStart: number;
  cutEnd: number;
  name: string;
  type: PrunePartType;
  pieces: FlatePiece[];
  deflateLength: number;
  inflatedSize: number;
  deflateCrc: number;
  /** Packed pieces in this cut that were already in the store. */
  duplicatePieces: number;
  duplicateBytes: number;
  /** Zlib-exact preset that reproduced the raw deflate (kind 1). */
  presetId?: number;
  kind: typeof KIND_ZLIB_EXACT | typeof KIND_PREFLATE;
  reconBlob?: Buffer;
}

function dictionary(data: Buffer, dataStart: number): string {
  const text = data.subarray(Math.max(0, dataStart - DICT_LOOKBACK), dataStart).toString('latin1');
  let header: RegExpExecArray | null = null;
  for (const m of text.matchAll(/(\d+)\s+(\d+)\s+obj\b/g)) header = m;
  return header ? text.slice(header.index + header[0].length) : text;
}

function piecesFor(
  type: PrunePartType,
  name: string,
  inflated: Buffer,
  store: FlateChunkStore
): { pieces: FlatePiece[]; duplicatePieces: number; duplicateBytes: number } | null {
  const ends = type === 'font' ? fineChunkEnds(inflated) : [inflated.length];
  const pieces: FlatePiece[] = [];
  let duplicatePieces = 0;
  let duplicateBytes = 0;
  let packed = false;
  let pos = 0;
  for (const end of ends) {
    const piece = inflated.subarray(pos, end);
    pos = end;
    if (piece.length < FLATE_INLINE_MAX) {
      if (piece.length > 0) pieces.push({ inline: Buffer.from(piece) });
      continue;
    }
    const added = store.add(piece, {
      className: solidClassFor(type, name),
      sortKey: `${type}:${name.toLowerCase()}`,
    });
    pieces.push({ id: added.id });
    packed = true;
    if (!added.fresh) {
      duplicatePieces++;
      duplicateBytes += piece.length;
    }
  }
  return packed ? { pieces, duplicatePieces, duplicateBytes } : null;
}

/**
 * Flate cuts for `parts`, in file order. `/Encrypt` keeps the whole file on
 * the stored-part path: a wrong inflate must not be written into the pack.
 */
export function planPdfFlate(
  data: Buffer,
  parts: readonly PdfPart[],
  store: FlateChunkStore
): FlateCut[] {
  if (data.includes(Buffer.from('/Encrypt'))) return [];
  const cuts: FlateCut[] = [];
  for (const part of parts) {
    if (!isFlateDecode(dictionary(data, part.dataStart))) continue;
    const body = data.subarray(part.dataStart, part.dataEnd);
    let kind: typeof KIND_ZLIB_EXACT | typeof KIND_PREFLATE = KIND_ZLIB_EXACT;
    let inflated: Buffer;
    let deflateLength: number;
    let presetId: number | undefined;
    let reconBlob: Buffer | undefined;
    const verified = verifiedRawDeflate(body);
    if (verified) {
      inflated = verified.inflated;
      deflateLength = verified.deflateLength;
      presetId = verified.presetId;
    } else if (
      body.length >= 3 &&
      isZlibHeader(body[0]!, body[1]!) &&
      preflateAvailable()
    ) {
      try {
        const decoded = preflateDecode(body.subarray(2));
        const raw = preflateReencode(decoded.inflated, decoded.reconBlob);
        if (2 + raw.length > body.length) continue;
        if (!raw.equals(body.subarray(2, 2 + raw.length))) continue;
        inflated = decoded.inflated;
        deflateLength = raw.length;
        kind = KIND_PREFLATE;
        reconBlob = decoded.reconBlob;
      } catch {
        continue;
      }
    } else {
      continue;
    }
    const cutStart = part.dataStart + 2;
    const cutEnd = cutStart + deflateLength;
    if (cutEnd > part.dataEnd) continue;
    const planned = piecesFor(part.type, part.name, inflated, store);
    if (!planned) continue;
    cuts.push({
      bodyStart: part.dataStart,
      bodyEnd: part.dataEnd,
      cutStart,
      cutEnd,
      name: part.name,
      type: part.type,
      pieces: planned.pieces,
      deflateLength,
      inflatedSize: inflated.length,
      deflateCrc: zlibCrc32(body.subarray(2, 2 + deflateLength)) >>> 0,
      duplicatePieces: planned.duplicatePieces,
      duplicateBytes: planned.duplicateBytes,
      presetId,
      kind,
      reconBlob,
    });
  }
  return cuts;
}
