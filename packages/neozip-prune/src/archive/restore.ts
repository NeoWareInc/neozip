/**
 * Streaming restore of archive entries with fixed-size buffers and no file-size
 * limit. `NZP1` entries splice each restored part from `META-INF/PRUNE/ITEMS/`
 * back into the skeleton; plain entries are decompressed. Size, CRC-32 and
 * SHA-256 are checked on the fly.
 */

import { createHash } from 'crypto';
import { createReadStream } from 'fs';
import type { Readable } from 'stream';
import {
  createInflateRaw,
  createZstdDecompress,
  crc32 as zlibCrc32,
  inflateRawSync,
  zstdDecompressSync,
} from 'zlib';
import { preflateReencode } from '../flate/preflate';
import { rawDeflate, rawDeflateWithPreset } from '../pdf/flate';
import { FormatError } from '../core/varint';
import { IntegrityError } from './errors';
import { DecodedFlatePack, FLATE_PACK_NAME } from './flate-pack';
import {
  MATCH_MODE,
  PRUNE_ITEM_METHOD,
  PRUNE_METHOD,
  prunedItemEntryName,
  type PruneManifest,
  type RestorationTableEntry,
} from './manifest';
import type { MemberIndex } from './members';
import {
  decodeNzp1Header,
  KIND_PREFLATE,
  KIND_ZLIB_EXACT,
  NZP1_VERSION_V3,
  type Nzp1Header,
} from './nzp1';
import { ChunkedSkeletonReader } from './skeleton';
import { copyFdSlice, readFdSlice } from './zip-writer';

/** Where an archive member's stored bytes sit. */
export interface MemberLocation {
  name: string;
  dataStart: number;
  compressedSize: number;
  method: number;
  /** CRC-32 from the ZIP header; for a method 0xD0 entry it must equal `rebuiltCrc32`. */
  crc32: number;
  /** From Extra Field `0x034E`; required on every `0xD0` / `0xD1` entry. */
  realMethod?: number | null;
}

export interface RestoredEntry {
  size: number;
  crc32: number;
  sha256: Buffer;
}

class RunningCheck {
  crc = 0;
  size = 0;
  private readonly sha: ReturnType<typeof createHash> | null;

  constructor(checkSha256: boolean) {
    this.sha = checkSha256 ? createHash('sha256') : null;
  }

  update(chunk: Buffer): void {
    this.crc = zlibCrc32(chunk, this.crc);
    this.sha?.update(chunk);
    this.size += chunk.length;
  }

  finish(
    entry: string,
    expected: { size: number; crc32: number; sha256?: Buffer | null }
  ): RestoredEntry {
    if (this.size !== expected.size) {
      throw new IntegrityError(
        `${entry}: rebuilt ${this.size} bytes, expected ${expected.size}`,
        entry
      );
    }
    if (this.crc >>> 0 !== expected.crc32 >>> 0) {
      throw new IntegrityError(`${entry}: CRC-32 of the rebuilt file does not match`, entry);
    }
    const sha256 = this.sha?.digest() ?? Buffer.alloc(0);
    if (expected.sha256 && !sha256.equals(expected.sha256)) {
      throw new IntegrityError(`${entry}: SHA-256 of the rebuilt file does not match`, entry);
    }
    return { size: this.size, crc32: this.crc >>> 0, sha256 };
  }
}

/** Read the `NZP1` header and Restoration Table without reading a large skeleton. */
function readNzp1Header(fd: number, loc: MemberLocation): Nzp1Header {
  let windowSize = Math.min(loc.compressedSize, 64 * 1024);
  for (;;) {
    try {
      return decodeNzp1Header(readFdSlice(fd, loc.dataStart, windowSize));
    } catch (err) {
      if (windowSize >= loc.compressedSize) throw err;
      windowSize = Math.min(loc.compressedSize, windowSize * 4);
    }
  }
}

/** Reused across entries so the Flate pack is decompressed once per archive. */
export interface FlatePackCache {
  pack?: DecodedFlatePack;
}

export function restoreNzp1Entry(opts: {
  archiveFd: number;
  entry: MemberLocation;
  uncompressedSize: number;
  declaredSha256: Buffer | null;
  manifest: PruneManifest | null;
  members: Pick<MemberIndex, 'get'>;
  packCache?: FlatePackCache;
  onChunk?: (chunk: Buffer) => void;
}): RestoredEntry {
  const { archiveFd: fd, entry } = opts;
  const name = entry.name;
  if (entry.method !== PRUNE_METHOD) {
    throw new FormatError(`${name}: expected method 0xD0 (PRUNE), got ${entry.method}`);
  }
  if (entry.realMethod == null) {
    throw new FormatError(`${name}: missing Extra Field 0x034E (prune real method)`);
  }
  const header = readNzp1Header(fd, entry);
  const expectedReal =
    header.skeletonCodec === 'raw' ? 0 : header.skeletonCodec === 'deflate' ? 8 : 93;
  if (entry.realMethod !== expectedReal) {
    throw new FormatError(
      `${name}: Extra Field 0x034E realMethod ${entry.realMethod} does not match NZP1 skeleton codec`
    );
  }
  const recordedSha = header.rebuiltSha256;
  if (Boolean(opts.declaredSha256) !== Boolean(recordedSha)) {
    throw new IntegrityError(`${name}: SHA-256 is missing from the NZP1 header or Extra Field 0x014E`, name);
  }
  if (opts.declaredSha256 && recordedSha && !opts.declaredSha256.equals(recordedSha)) {
    throw new IntegrityError(`${name}: NZP1 hash differs from Extra Field 0x014E`, name);
  }
  if (header.rebuiltSize !== opts.uncompressedSize) {
    throw new IntegrityError(`${name}: NZP1 size differs from the entry size`, name);
  }
  if (header.rebuiltCrc32 >>> 0 !== entry.crc32 >>> 0) {
    throw new IntegrityError(`${name}: NZP1 CRC-32 differs from the entry CRC-32`, name);
  }
  if (header.skeletonDataOffset + header.skeletonSize !== entry.compressedSize) {
    throw new FormatError(`${name}: NZP1 skeleton size does not match the entry payload size`);
  }

  const check = new RunningCheck(header.rebuiltSha256 != null);
  const emit = (chunk: Buffer): void => {
    if (chunk.length === 0) return;
    check.update(chunk);
    opts.onChunk?.(chunk);
  };
  const flatePack = (): DecodedFlatePack => {
    if (opts.packCache?.pack) return opts.packCache.pack;
    const loc = opts.members.get(FLATE_PACK_NAME);
    if (!loc || loc.method !== 0) {
      throw new IntegrityError(`${name}: Flate pack ${FLATE_PACK_NAME} is missing`, name);
    }
    const decoded = new DecodedFlatePack(readFdSlice(fd, loc.dataStart, loc.compressedSize));
    if (opts.packCache) opts.packCache.pack = decoded;
    return decoded;
  };
  const spliceFlate = (r: RestorationTableEntry): void => {
    const pieces = r.pieces ?? [];
    const parts: Buffer[] = [];
    let inflated = 0;
    for (const piece of pieces) {
      if (piece.inline) {
        parts.push(piece.inline);
        inflated += piece.inline.length;
        continue;
      }
      if (!piece.id) throw new FormatError(`${name}: empty flate piece in ${r.name}`);
      const data = flatePack().get(piece.id);
      if (!data) throw new IntegrityError(`${name}: flate chunk for ${r.name} is missing`, name);
      parts.push(data);
      inflated += data.length;
    }
    if (inflated !== r.uncompressedSize) {
      throw new IntegrityError(`${name}: flate pieces for ${r.name} have the wrong length`, name);
    }
    const plain = Buffer.concat(parts, inflated);
    let got: Buffer;
    if (header.version === NZP1_VERSION_V3 && r.kind === KIND_PREFLATE) {
      if (!r.reconBlob) {
        throw new FormatError(`${name}: preflate restoration for ${r.name} lacks recon blob`);
      }
      got = preflateReencode(plain, r.reconBlob);
    } else if (header.version === NZP1_VERSION_V3 && r.kind === KIND_ZLIB_EXACT) {
      got = rawDeflateWithPreset(plain, r.presetId ?? 0);
    } else if (header.matchMode === MATCH_MODE.FLATE_PACK) {
      got = rawDeflate(plain);
    } else {
      got = rawDeflateWithPreset(plain, r.presetId ?? 0);
    }
    if (got.length !== r.compressedSize || zlibCrc32(got) >>> 0 !== r.crc32 >>> 0) {
      throw new IntegrityError(`${name}: rebuilt flate for ${r.name} does not match`, name);
    }
    emit(got);
  };
  const splice = (r: RestorationTableEntry): void => {
    if (r.pieces || r.kind === KIND_ZLIB_EXACT || r.kind === KIND_PREFLATE) {
      spliceFlate(r);
      return;
    }
    const storeName =
      opts.manifest?.prunedItems.find(
        (it) => it.type === r.type && it.crc32 >>> 0 === r.crc32 >>> 0
      )?.storeName ?? prunedItemEntryName(r.type, r.crc32);
    const loc = opts.members.get(storeName);
    if (!loc) {
      throw new IntegrityError(`${name}: pruned part ${storeName} is missing`, name);
    }
    if (loc.method !== PRUNE_ITEM_METHOD || loc.compressedSize !== r.compressedSize) {
      throw new IntegrityError(`${name}: pruned part ${storeName} does not match ${r.name}`, name);
    }
    if (loc.realMethod == null) {
      throw new FormatError(`${storeName}: missing Extra Field 0x034E (prune real method)`);
    }
    if (loc.realMethod !== 0) {
      throw new FormatError(
        `${storeName}: unsupported PRUNE-ITEM realMethod ${loc.realMethod} (only store/0 is implemented)`
      );
    }
    copyFdSlice(fd, loc.dataStart, loc.compressedSize, emit);
  };

  const restorations = [...header.restorationTable].sort(
    (a, b) => a.skeletonOffset - b.skeletonOffset
  );
  const skeletonStart = entry.dataStart + header.skeletonDataOffset;
  const payload =
    header.skeletonCodec === 'raw'
      ? null
      : readFdSlice(fd, skeletonStart, header.skeletonSize);

  let skeletonLength: number;
  let emitSkeleton: (from: number, to: number) => void;
  if (header.skeletonCodec === 'raw') {
    skeletonLength = header.skeletonSize;
    emitSkeleton = (from, to) => {
      if (to <= from) return;
      copyFdSlice(fd, skeletonStart + from, to - from, emit);
    };
  } else if (header.skeletonChunked) {
    // Uncompressed length is rebuiltSize minus restored part bytes.
    const restoredBytes = restorations.reduce((n, r) => n + r.compressedSize, 0);
    const uncompressed = header.rebuiltSize - restoredBytes;
    if (uncompressed < 0) {
      throw new FormatError(`${name}: chunked skeleton length is inconsistent`);
    }
    const reader = new ChunkedSkeletonReader(payload!, header.skeletonCodec, uncompressed);
    skeletonLength = reader.uncompressedSize;
    emitSkeleton = (from, to) => reader.copyRange(from, to, emit);
  } else {
    const skeleton = decompressSkeleton(header.skeletonCodec, payload!);
    skeletonLength = skeleton.length;
    emitSkeleton = (from, to) => {
      if (to <= from) return;
      emit(skeleton.subarray(from, to));
    };
  }

  let cursor = 0;
  for (const r of restorations) {
    if (r.skeletonOffset < cursor || r.skeletonOffset > skeletonLength) {
      throw new FormatError(`${name}: invalid restoration offset ${r.skeletonOffset}`);
    }
    emitSkeleton(cursor, r.skeletonOffset);
    cursor = r.skeletonOffset;
    splice(r);
  }
  emitSkeleton(cursor, skeletonLength);

  return check.finish(name, {
    size: header.rebuiltSize,
    crc32: header.rebuiltCrc32,
    sha256: header.rebuiltSha256,
  });
}

function decompressSkeleton(codec: 'zstd' | 'deflate', bytes: Buffer): Buffer {
  return codec === 'deflate' ? inflateRawSync(bytes) : zstdDecompressSync(bytes);
}

/** Decompress a plain (Stored, Deflate or zstd) entry as a stream. */
export async function restorePlainEntry(opts: {
  archivePath: string;
  entry: MemberLocation;
  uncompressedSize: number;
  crc32: number;
  sha256: Buffer | null;
  onChunk?: (chunk: Buffer) => void;
}): Promise<RestoredEntry> {
  const { entry } = opts;
  const check = new RunningCheck(opts.sha256 != null);
  if (entry.compressedSize > 0) {
    const raw = createReadStream(opts.archivePath, {
      start: entry.dataStart,
      end: entry.dataStart + entry.compressedSize - 1,
    });
    let stream: Readable = raw;
    if (entry.method !== 0) {
      if (entry.method !== 8 && entry.method !== 93) {
        raw.on('error', () => undefined);
        raw.destroy();
        throw new FormatError(`${entry.name}: unsupported compression method ${entry.method}`);
      }
      const decoder = entry.method === 8 ? createInflateRaw() : createZstdDecompress();
      raw.on('error', (err) => decoder.destroy(err));
      stream = raw.pipe(decoder);
    }
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      check.update(chunk);
      opts.onChunk?.(chunk);
    }
  }
  return check.finish(entry.name, {
    size: opts.uncompressedSize,
    crc32: opts.crc32,
    sha256: opts.sha256,
  });
}
