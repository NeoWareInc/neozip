/**
 * `NZP1` payload of a part-pruned entry: header, Restoration Table, then the
 * document skeleton (the original file with the restored members' stored bytes
 * cut out).
 */

import { HASH_LENGTH } from '../core/hash';
import { ByteReader, ByteWriter, FormatError } from '../core/varint';
import { PRUNE_PART_TYPES, type PrunePartType } from '../zip/classify';
import { MATCH_MODE, type FlatePiece, type RestorationTableEntry } from './manifest';

export const NZP1_MAGIC = Buffer.from('NZP1', 'ascii');
export const NZP1_VERSION = 1;
/** Flate-pack entries. Version 1 readers reject this. */
export const NZP1_VERSION_FLATE = 2;
/** Unpacked solid-pack entries (`matchMode` 0x04). Older readers reject this. */
export const NZP1_VERSION_V3 = 3;
const KIND_STORED = 0;
const KIND_FLATE = 1;
/** Zlib-exact unpacked member (NZP1 v3). */
export const KIND_ZLIB_EXACT = 1;
/** Preflate unpacked member (NZP1 v3). */
export const KIND_PREFLATE = 2;
const FLAG_SKELETON_ZSTD = 1;
const FLAG_SKELETON_DEFLATE = 2;
/** No `rebuiltSha256` follows the CRC-32 (writer opted out of SHA-256). */
const FLAG_OMIT_SHA256 = 4;
/**
 * Skeleton bytes are a chunked frame table (blockSize, frameCount, lengths,
 * then independent compressed frames). Must be set with zstd or deflate.
 */
export const FLAG_SKELETON_CHUNKED = 8;
const FLAG_KNOWN =
  FLAG_SKELETON_ZSTD | FLAG_SKELETON_DEFLATE | FLAG_OMIT_SHA256 | FLAG_SKELETON_CHUNKED;

/** How the skeleton bytes inside an NZP1 payload are encoded. */
export type SkeletonCodec = 'raw' | 'zstd' | 'deflate';

export interface Nzp1Header {
  version: number;
  matchMode: number;
  skeletonCodec: SkeletonCodec;
  /** True when skeletonBytes use the chunked frame table. */
  skeletonChunked: boolean;
  rebuiltSize: number;
  rebuiltCrc32: number;
  /** SHA-256 of the rebuilt file, or null when the writer did not record one. */
  rebuiltSha256: Buffer | null;
  restorationTable: RestorationTableEntry[];
  skeletonSize: number;
  /** Byte offset in the NZP1 payload where `skeletonBytes` begins. */
  skeletonDataOffset: number;
}

function codecToFlags(codec: SkeletonCodec, chunked: boolean): number {
  let flags = 0;
  if (codec === 'zstd') flags |= FLAG_SKELETON_ZSTD;
  else if (codec === 'deflate') flags |= FLAG_SKELETON_DEFLATE;
  if (chunked) {
    if (codec === 'raw') throw new FormatError('chunked skeleton requires a compression codec');
    flags |= FLAG_SKELETON_CHUNKED;
  }
  return flags;
}

function codecFromFlags(flags: number): { codec: SkeletonCodec; chunked: boolean } {
  if (flags & ~FLAG_KNOWN) throw new FormatError(`unknown NZP1 flags ${flags}`);
  if ((flags & FLAG_SKELETON_ZSTD) !== 0 && (flags & FLAG_SKELETON_DEFLATE) !== 0) {
    throw new FormatError(`NZP1 flags ${flags} set both skeleton codecs`);
  }
  const chunked = (flags & FLAG_SKELETON_CHUNKED) !== 0;
  let codec: SkeletonCodec = 'raw';
  if ((flags & FLAG_SKELETON_ZSTD) !== 0) codec = 'zstd';
  else if ((flags & FLAG_SKELETON_DEFLATE) !== 0) codec = 'deflate';
  if (chunked && codec === 'raw') {
    throw new FormatError('chunked skeleton flag set without a compression codec');
  }
  return { codec, chunked };
}

function partTypeToCode(type: PrunePartType): number {
  const idx = PRUNE_PART_TYPES.indexOf(type);
  return idx >= 0 ? idx : PRUNE_PART_TYPES.indexOf('structure');
}

function codeToPartType(code: number): PrunePartType {
  const t = PRUNE_PART_TYPES[code];
  if (!t) throw new FormatError(`unknown NZP1 partType code ${code}`);
  return t;
}

function versionForMatchMode(matchMode: number): number {
  if (matchMode === MATCH_MODE.UNPACKED_SOLID) return NZP1_VERSION_V3;
  if (matchMode === MATCH_MODE.FLATE_PACK) return NZP1_VERSION_FLATE;
  return NZP1_VERSION;
}

export function isNzp1Payload(buf: Buffer): boolean {
  return buf.length >= 4 && buf.subarray(0, 4).equals(NZP1_MAGIC);
}

export function encodeNzp1Header(
  header: Omit<Nzp1Header, 'version' | 'skeletonDataOffset'>
): Buffer {
  const sha = header.rebuiltSha256;
  const omitSha = sha == null || sha.length === 0;
  if (!omitSha && sha.length !== HASH_LENGTH) {
    throw new RangeError('rebuiltSha256 must be 32 bytes');
  }
  const version = versionForMatchMode(header.matchMode);
  const hasKind = version >= NZP1_VERSION_FLATE;
  const w = new ByteWriter(64 + header.restorationTable.length * 48);
  w.bytes(NZP1_MAGIC)
    .u8(version)
    .u8(header.matchMode)
    .u8(
      codecToFlags(header.skeletonCodec, header.skeletonChunked) |
        (omitSha ? FLAG_OMIT_SHA256 : 0)
    );
  w.varint(header.rebuiltSize);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32LE(header.rebuiltCrc32 >>> 0, 0);
  w.bytes(crcBuf);
  if (!omitSha) w.bytes(sha);
  w.varint(header.restorationTable.length);
  for (const r of header.restorationTable) {
    w.varint(r.skeletonOffset);
    if (hasKind) {
      if (version === NZP1_VERSION_V3) {
        const kind = r.kind ?? (r.pieces ? KIND_FLATE : KIND_STORED);
        w.u8(kind);
      } else {
        w.u8(r.pieces ? KIND_FLATE : KIND_STORED);
      }
    }
    writeStoredFields(w, r, version);
  }
  w.varint(header.skeletonSize);
  return w.finish();
}

function writeStoredFields(w: ByteWriter, r: RestorationTableEntry, version: number): void {
  const nameBytes = Buffer.from(r.name, 'utf8');
  const fixed = Buffer.allocUnsafe(6);
  fixed.writeUInt32LE(r.crc32 >>> 0, 0);
  fixed.writeUInt16LE(r.method & 0xffff, 4);
  w.u8(partTypeToCode(r.type))
    .bytes(fixed)
    .varint(r.compressedSize)
    .varint(r.uncompressedSize)
    .varint(nameBytes.length)
    .bytes(nameBytes);
  if (version === NZP1_VERSION_V3 && (r.kind === KIND_ZLIB_EXACT || r.kind === KIND_PREFLATE)) {
    if (r.kind === KIND_ZLIB_EXACT) {
      w.u8(r.presetId ?? 0);
    } else if (r.reconBlob) {
      w.u8(1).varint(r.reconBlob.length).bytes(r.reconBlob);
    } else if (r.reconBlobId) {
      if (r.reconBlobId.length !== HASH_LENGTH) throw new FormatError('recon blob id must be 32 bytes');
      w.u8(0).bytes(r.reconBlobId);
    } else {
      throw new FormatError('preflate restoration lacks a reconstruction blob');
    }
    const pieces = r.pieces ?? [];
    w.varint(pieces.length);
    for (const piece of pieces) writePiece(w, piece);
    return;
  }
  if (!r.pieces) return;
  w.varint(r.pieces.length);
  for (const piece of r.pieces) writePiece(w, piece);
}

function writePiece(w: ByteWriter, piece: FlatePiece): void {
  if (piece.inline && piece.id) throw new FormatError('flate piece sets both id and inline bytes');
  if (piece.inline) {
    w.u8(1).varint(piece.inline.length).bytes(piece.inline);
    return;
  }
  if (!piece.id || piece.id.length !== HASH_LENGTH)
    throw new FormatError('flate piece has no chunk id');
  w.u8(0).bytes(piece.id);
}

function readStoredFields(r: ByteReader, skeletonOffset: number): RestorationTableEntry {
  const type = codeToPartType(r.u8());
  const fixed = r.bytes(6);
  const crc32 = fixed.readUInt32LE(0);
  const method = fixed.readUInt16LE(4);
  const compressedSize = r.varint();
  const uncompressedSize = r.varint();
  const nameLen = r.varint();
  const name = r.bytes(nameLen).toString('utf8');
  return { name, type, crc32, skeletonOffset, compressedSize, uncompressedSize, method };
}

function readPiece(r: ByteReader): FlatePiece {
  const flags = r.u8();
  if (flags === 1) return { inline: Buffer.from(r.bytes(r.varint())) };
  if (flags !== 0) throw new FormatError(`unknown flate piece flags ${flags}`);
  return { id: Buffer.from(r.bytes(HASH_LENGTH)) };
}

function readPieces(r: ByteReader): FlatePiece[] {
  const pieces: FlatePiece[] = [];
  const n = r.varint();
  for (let p = 0; p < n; p++) pieces.push(readPiece(r));
  return pieces;
}

export function decodeNzp1Header(buf: Buffer): Nzp1Header {
  const r = new ByteReader(buf);
  if (!r.bytes(4).equals(NZP1_MAGIC)) throw new FormatError('not an NZP1 pruned entry');
  const version = r.u8();
  if (
    version !== NZP1_VERSION &&
    version !== NZP1_VERSION_FLATE &&
    version !== NZP1_VERSION_V3
  ) {
    throw new FormatError(`unsupported NZP1 version ${version}`);
  }
  const matchMode = r.u8();
  if (version === NZP1_VERSION && matchMode !== MATCH_MODE.PART_CRC32) {
    throw new FormatError(`unsupported NZP1 matchMode ${matchMode}`);
  }
  if (version === NZP1_VERSION_FLATE && matchMode !== MATCH_MODE.FLATE_PACK) {
    throw new FormatError(`unsupported NZP1 matchMode ${matchMode}`);
  }
  if (version === NZP1_VERSION_V3 && matchMode !== MATCH_MODE.UNPACKED_SOLID) {
    throw new FormatError(`unsupported NZP1 matchMode ${matchMode}`);
  }
  const flags = r.u8();
  const { codec: skeletonCodec, chunked: skeletonChunked } = codecFromFlags(flags);
  const rebuiltSize = r.varint();
  const rebuiltCrc32 = r.bytes(4).readUInt32LE(0);
  const rebuiltSha256 = flags & FLAG_OMIT_SHA256 ? null : Buffer.from(r.bytes(HASH_LENGTH));
  const count = r.varint();
  const restorationTable: RestorationTableEntry[] = [];
  const hasKind = version >= NZP1_VERSION_FLATE;
  for (let i = 0; i < count; i++) {
    const skeletonOffset = r.varint();
    const kind = hasKind ? r.u8() : KIND_STORED;
    const entry = readStoredFields(r, skeletonOffset);
    if (version === NZP1_VERSION_V3) {
      if (kind !== KIND_STORED && kind !== KIND_ZLIB_EXACT && kind !== KIND_PREFLATE) {
        throw new FormatError(`unknown NZP1 restoration kind ${kind}`);
      }
      entry.kind = kind;
      if (kind === KIND_ZLIB_EXACT) {
        entry.presetId = r.u8();
        entry.pieces = readPieces(r);
        entry.flatePieces = entry.pieces.length;
      } else if (kind === KIND_PREFLATE) {
        const reconFlags = r.u8();
        if (reconFlags === 1) entry.reconBlob = Buffer.from(r.bytes(r.varint()));
        else if (reconFlags === 0) entry.reconBlobId = Buffer.from(r.bytes(HASH_LENGTH));
        else throw new FormatError(`unknown recon blob flags ${reconFlags}`);
        entry.pieces = readPieces(r);
        entry.flatePieces = entry.pieces.length;
      }
    } else if (kind === KIND_FLATE) {
      entry.pieces = readPieces(r);
      entry.flatePieces = entry.pieces.length;
    } else if (kind !== KIND_STORED) {
      throw new FormatError(`unknown NZP1 restoration kind ${kind}`);
    }
    restorationTable.push(entry);
  }
  const skeletonSize = r.varint();
  return {
    version,
    matchMode,
    skeletonCodec,
    skeletonChunked,
    rebuiltSize,
    rebuiltCrc32,
    rebuiltSha256,
    restorationTable,
    skeletonSize,
    skeletonDataOffset: r.pos,
  };
}
