/**
 * Solid pack of inflated pieces (`META-INF/PRUNE/FLATE.NZFP`).
 *
 * Version 1: single zstd payload, chunks in first-seen order (PDF Flate pack).
 * Version 2: class-grouped, block-indexed zstd frames for random-access extract.
 *
 *   v2:
 *   magic "NZFP" | version u8 (= 2) | flags u8 (bit 0 = blocks may be zstd)
 *   | blockCount varint
 *   | blocks: blockCount * (uncompressedLength varint | compressedLength varint)
 *   | chunkCount varint
 *   | index: chunkCount * (sha256[32] | length varint | blockIndex varint | offsetInBlock varint)
 *   | payload: concatenation of stored blocks
 *
 * A v2 block whose two lengths are equal is stored raw; any other block is a zstd frame.
 */

import { createHash } from 'crypto';
import { constants, zstdCompressSync, zstdDecompressSync } from 'zlib';
import { HASH_LENGTH } from '../core/hash';
import { ByteReader, ByteWriter, FormatError } from '../core/varint';
import type { PrunePartType } from '../zip/classify';

export const FLATE_PACK_MAGIC = Buffer.from('NZFP', 'ascii');
export const FLATE_PACK_VERSION = 1;
export const FLATE_PACK_VERSION_V2 = 2;
export const FLATE_PACK_NAME = 'META-INF/PRUNE/FLATE.NZFP';
/** Default zstd level for the pack payload. */
export const FLATE_PACK_ZSTD_LEVEL = 10;
/** Uncompressed bytes per solid block (v2). */
export const SOLID_BLOCK_SIZE = 8 * 1024 * 1024;
const FLAG_ZSTD = 1;

export type SolidClass = 'xml' | 'font' | 'media' | 'other';

export interface FlateChunk {
  id: Buffer;
  data: Buffer;
  className?: SolidClass;
  sortKey?: string;
}

/** Insertion-ordered inflated pieces. The id is the SHA-256 of `data`. */
export class FlateChunkStore {
  readonly chunks: FlateChunk[] = [];
  private readonly seen = new Set<string>();

  add(
    piece: Buffer,
    meta?: { className?: SolidClass; sortKey?: string }
  ): { id: Buffer; fresh: boolean } {
    const id = createHash('sha256').update(piece).digest();
    const hex = id.toString('hex');
    if (this.seen.has(hex)) return { id, fresh: false };
    this.seen.add(hex);
    this.chunks.push({
      id,
      data: Buffer.from(piece),
      className: meta?.className,
      sortKey: meta?.sortKey,
    });
    return { id, fresh: true };
  }

  get rawBytes(): number {
    return this.chunks.reduce((n, c) => n + c.data.length, 0);
  }
}

export function solidClassFor(type: PrunePartType, name: string): SolidClass {
  if (type === 'font') return 'font';
  if (type === 'image') return 'media';
  const n = name.toLowerCase();
  if (/\.(xml|xhtml|html|htm|css|txt|js|json|mf)$/.test(n) || type === 'style' || type === 'theme') {
    return 'xml';
  }
  if (type === 'content' || type === 'metadata' || type === 'structure') return 'xml';
  return 'other';
}

const CLASS_ORDER: Record<SolidClass, number> = {
  xml: 0,
  font: 1,
  media: 2,
  other: 3,
};

function sortChunksForSolid(chunks: readonly FlateChunk[]): FlateChunk[] {
  return [...chunks].sort((a, b) => {
    const ca = CLASS_ORDER[a.className ?? 'other'];
    const cb = CLASS_ORDER[b.className ?? 'other'];
    if (ca !== cb) return ca - cb;
    const ka = a.sortKey ?? '';
    const kb = b.sortKey ?? '';
    if (ka < kb) return -1;
    if (ka > kb) return 1;
    return a.id.compare(b.id);
  });
}

/** Version 1 pack (PDF Flate path / backward compatible). */
export function encodeFlatePack(chunks: readonly FlateChunk[]): Buffer {
  const rawSize = chunks.reduce((n, c) => n + c.data.length, 0);
  const raw = Buffer.concat(
    chunks.map((c) => c.data),
    rawSize
  );
  const payload =
    raw.length === 0
      ? raw
      : zstdCompressSync(raw, {
          params: { [constants.ZSTD_c_compressionLevel]: FLATE_PACK_ZSTD_LEVEL },
        });
  const w = new ByteWriter(16 + chunks.length * 36 + payload.length);
  w.bytes(FLATE_PACK_MAGIC)
    .u8(FLATE_PACK_VERSION)
    .u8(raw.length === 0 ? 0 : FLAG_ZSTD);
  w.varint(chunks.length);
  for (const c of chunks) {
    if (c.id.length !== HASH_LENGTH) throw new RangeError('flate chunk id must be 32 bytes');
    w.bytes(c.id).varint(c.data.length);
  }
  w.varint(payload.length).bytes(payload);
  return w.finish();
}

/**
 * Version 2 solid pack: class-grouped chunks in bounded zstd blocks with a
 * random-access index.
 */
export function encodeSolidPack(
  chunks: readonly FlateChunk[],
  opts?: { blockSize?: number; level?: number }
): Buffer {
  const blockSize = opts?.blockSize ?? SOLID_BLOCK_SIZE;
  const level = opts?.level ?? FLATE_PACK_ZSTD_LEVEL;
  const ordered = sortChunksForSolid(chunks);
  const blocks: { raw: Buffer; compressed: Buffer }[] = [];
  const index: { id: Buffer; length: number; blockIndex: number; offset: number }[] = [];

  let current: Buffer[] = [];
  let currentSize = 0;
  const flush = (): void => {
    if (current.length === 0) return;
    const raw = Buffer.concat(current, currentSize);
    const zstd = zstdCompressSync(raw, {
      params: { [constants.ZSTD_c_compressionLevel]: level },
    });
    // Readers tell the two forms apart by length, so a frame that is not shorter is not used.
    blocks.push({ raw, compressed: zstd.length < raw.length ? zstd : raw });
    current = [];
    currentSize = 0;
  };

  for (const c of ordered) {
    if (c.id.length !== HASH_LENGTH) throw new RangeError('flate chunk id must be 32 bytes');
    if (currentSize > 0 && currentSize + c.data.length > blockSize) flush();
    index.push({
      id: c.id,
      length: c.data.length,
      blockIndex: blocks.length,
      offset: currentSize,
    });
    current.push(c.data);
    currentSize += c.data.length;
  }
  flush();

  const payload = Buffer.concat(blocks.map((b) => b.compressed));
  const w = new ByteWriter(32 + index.length * 48 + blocks.length * 16 + payload.length);
  w.bytes(FLATE_PACK_MAGIC)
    .u8(FLATE_PACK_VERSION_V2)
    .u8(blocks.some((b) => b.compressed.length < b.raw.length) ? FLAG_ZSTD : 0);
  w.varint(blocks.length);
  for (const b of blocks) {
    w.varint(b.raw.length).varint(b.compressed.length);
  }
  w.varint(index.length);
  for (const item of index) {
    w.bytes(item.id).varint(item.length).varint(item.blockIndex).varint(item.offset);
  }
  w.bytes(payload);
  return w.finish();
}

function isZstdFrame(data: Buffer): boolean {
  return data.length >= 4 && data.readUInt32LE(0) === 0xfd2fb528;
}

function hasId(chunk: Buffer, id: Buffer): boolean {
  return createHash('sha256').update(chunk).digest().equals(id);
}

export class DecodedFlatePack {
  private readonly byId = new Map<string, Buffer>();
  private readonly blockMeta: { uncompressed: number; compressed: number }[] = [];
  private readonly chunkMeta = new Map<
    string,
    { length: number; blockIndex: number; offset: number }
  >();
  private readonly compressedBlocks: Buffer[] = [];
  private readonly decodedBlocks = new Map<number, Buffer>();
  readonly version: number;
  private readonly zstdBlocks: boolean;

  constructor(buf: Buffer) {
    const r = new ByteReader(buf);
    if (!r.bytes(4).equals(FLATE_PACK_MAGIC)) throw new FormatError('not an NZFP flate pack');
    const version = r.u8();
    this.version = version;
    if (version !== FLATE_PACK_VERSION && version !== FLATE_PACK_VERSION_V2) {
      throw new FormatError(`unsupported NZFP version ${version}`);
    }
    const flags = r.u8();
    if ((flags & ~FLAG_ZSTD) !== 0) throw new FormatError(`unknown NZFP flags ${flags}`);
    this.zstdBlocks = (flags & FLAG_ZSTD) !== 0;

    if (version === FLATE_PACK_VERSION) {
      const count = r.varint();
      const index: { id: string; length: number }[] = [];
      for (let i = 0; i < count; i++) {
        const id = r.bytes(HASH_LENGTH).toString('hex');
        index.push({ id, length: r.varint() });
      }
      const payload = r.bytes(r.varint());
      if (!r.eof) throw new FormatError('NZFP has trailing bytes');
      const raw = (flags & FLAG_ZSTD) !== 0 ? zstdDecompressSync(payload) : payload;
      let off = 0;
      for (const item of index) {
        if (off + item.length > raw.length) throw new FormatError('NZFP payload is short');
        this.byId.set(item.id, raw.subarray(off, off + item.length));
        off += item.length;
      }
      if (off !== raw.length) throw new FormatError('NZFP payload does not match its index');
      return;
    }

    const blockCount = r.varint();
    for (let i = 0; i < blockCount; i++) {
      this.blockMeta.push({ uncompressed: r.varint(), compressed: r.varint() });
    }
    const chunkCount = r.varint();
    for (let i = 0; i < chunkCount; i++) {
      const id = r.bytes(HASH_LENGTH).toString('hex');
      this.chunkMeta.set(id, {
        length: r.varint(),
        blockIndex: r.varint(),
        offset: r.varint(),
      });
    }
    let payloadOff = 0;
    const payload = r.bytes(r.remaining);
    for (const meta of this.blockMeta) {
      this.compressedBlocks.push(payload.subarray(payloadOff, payloadOff + meta.compressed));
      payloadOff += meta.compressed;
    }
    if (payloadOff !== payload.length) throw new FormatError('NZFP v2 block lengths do not match payload');
  }

  private blockRaw(blockIndex: number): Buffer {
    const cached = this.decodedBlocks.get(blockIndex);
    if (cached) return cached;
    const meta = this.blockMeta[blockIndex];
    if (!meta) throw new FormatError(`NZFP block ${blockIndex} is missing`);
    const compressed = this.compressedBlocks[blockIndex]!;
    const stored = meta.uncompressed === compressed.length;
    if (!stored && !this.zstdBlocks) {
      throw new FormatError(`NZFP block ${blockIndex} has an invalid stored length`);
    }
    const raw = stored ? compressed : zstdDecompressSync(compressed);
    if (raw.length !== meta.uncompressed) {
      throw new FormatError(`NZFP block ${blockIndex} decompressed to the wrong size`);
    }
    this.decodedBlocks.set(blockIndex, raw);
    return raw;
  }

  private decodeEqualLengthFrame(frame: Buffer, blockIndex: number): Buffer {
    const raw = zstdDecompressSync(frame);
    if (raw.length !== frame.length) {
      throw new FormatError(`NZFP block ${blockIndex} decompressed to the wrong size`);
    }
    return raw;
  }

  get(id: Buffer): Buffer | undefined {
    const hex = id.toString('hex');
    const eager = this.byId.get(hex);
    if (eager) return eager;
    const meta = this.chunkMeta.get(hex);
    if (!meta) return undefined;
    const block = this.blockRaw(meta.blockIndex);
    if (meta.offset + meta.length > block.length) {
      throw new FormatError('NZFP chunk exceeds its block');
    }
    const chunk = block.subarray(meta.offset, meta.offset + meta.length);
    if (block === this.compressedBlocks[meta.blockIndex] && isZstdFrame(block) && !hasId(chunk, id)) {
      // neozip-prune 1.0.1 and earlier kept a zstd frame that was exactly as long as its data
      this.decodedBlocks.set(meta.blockIndex, this.decodeEqualLengthFrame(block, meta.blockIndex));
      return this.get(id);
    }
    return chunk;
  }
}
