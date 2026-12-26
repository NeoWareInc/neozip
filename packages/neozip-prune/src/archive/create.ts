/**
 * Two-pass streaming part-pruner.
 *
 * - Pass 1 lists each input's parts and records `(partType, crc32)` in a
 *   `PartCatalog`: a ZIP input's members from its Central Directory, a PDF's
 *   stream bodies by reading it once.
 * - Pass 2 streams each input once. Shared parts go under
 *   `META-INF/PRUNE/ITEMS/`; Deflate/Flate members that zlib-exact or preflate
 *   can rebuild go into `META-INF/PRUNE/FLATE.NZFP` (NZFP v2 solid pack) with
 *   `matchMode` 0x04. Other inputs are stored as plain entries.
 */

import { createHash } from 'crypto';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  fstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'fs';
import { dirname, join } from 'path';
import { pipeline } from 'stream/promises';
import { crc32 as zlibCrc32 } from 'zlib';
import { createPreflatePool, resolveGuardrails, type PreflatePool } from '../flate';
import { planPdfFlate } from '../pdf/plan';
import { VERSION } from '../version';
import { PartCatalog, formatPartKey } from '../zip/scan-cd';
import { encodeSolidPack, FLATE_PACK_NAME, FlateChunkStore } from './flate-pack';
import {
  assertCompressionLevel,
  compressStream,
  compressSync,
  compressionMethod,
  defaultPlainLevel,
  strongLevel,
  type Compression,
} from './compress';
import { resolveInputs, type FileInput, type InputFile } from './inputs';
import { planLayout, type PartLayout } from './layout';
import {
  MANIFEST_FORMAT,
  MANIFEST_NAME,
  MANIFEST_VERSION,
  MANIFEST_VERSION_V3,
  MATCH_MODE,
  PRUNE_METHOD,
  PRUNE_ITEM_METHOD,
  concatExtras,
  encodeManifest,
  pruneMethodExtra,
  prunedItemEntryName,
  sha256Extra,
  type FlatePackInfo,
  type ManifestEntry,
  type PruneManifest,
  type PartStats,
  type PrunedDataItem,
  type RestorationTableEntry,
} from './manifest';
import { encodeNzp1Header } from './nzp1';
import { encodeChunkedSkeleton, SKELETON_BLOCK_SIZE } from './skeleton';
import { planZipUnpack, type UnpackedCut } from './unpack-plan';
import { verifyPrunedArchive } from './verify';
import { StreamingZipWriter, copyFdSlice, readFdSlice } from './zip-writer';

export type { FileInput, InputFile } from './inputs';

/** PDFs larger than this stay on whole-stream matching. The Flate plan reads one file. */
const MAX_FLATE_PDF = 256 * 1024 * 1024;

interface PreparedSkeleton {
  /** Compressed or raw skeleton bytes, or null when streaming an uncompressed skeleton from disk. */
  bytes: Buffer | null;
  codec: 'raw' | Compression;
  chunked: boolean;
  /** Uncompressed skeleton length (always). */
  rawSize: number;
  /** Bytes written after the NZP1 header. */
  storedSize: number;
}

/**
 * Compress a skeleton with no size cap. Small skeletons use a single frame;
 * larger ones use the chunked frame table so restore still streams. Falls back
 * to raw when compression does not shrink the bytes.
 */
function prepareSkeleton(
  skelFd: number,
  rawSize: number,
  compression: Compression
): PreparedSkeleton {
  if (rawSize === 0) {
    return { bytes: Buffer.alloc(0), codec: 'raw', chunked: false, rawSize: 0, storedSize: 0 };
  }
  const raw = readFdSlice(skelFd, 0, rawSize);
  if (raw.length <= 64) {
    return { bytes: raw, codec: 'raw', chunked: false, rawSize, storedSize: raw.length };
  }
  const level = strongLevel(compression);
  if (raw.length <= SKELETON_BLOCK_SIZE) {
    const compressed = compressSync(raw, compression, level);
    if (compressed.length < raw.length) {
      return {
        bytes: compressed,
        codec: compression,
        chunked: false,
        rawSize,
        storedSize: compressed.length,
      };
    }
    return { bytes: raw, codec: 'raw', chunked: false, rawSize, storedSize: raw.length };
  }
  const chunked = encodeChunkedSkeleton(raw, compression, level);
  if (chunked) {
    return {
      bytes: chunked.bytes,
      codec: compression,
      chunked: true,
      rawSize,
      storedSize: chunked.bytes.length,
    };
  }
  return { bytes: null, codec: 'raw', chunked: false, rawSize, storedSize: rawSize };
}

export type { Compression } from './compress';

export interface CreateProgress {
  phase: 'scan' | 'unpack' | 'write' | 'verify';
  /** 0..1 when known. */
  ratio?: number;
  file?: string;
  message?: string;
}

export interface CreateOptions {
  /** Rebuild and check every file after writing (default true). */
  verify?: boolean;
  /**
   * Algorithm for plain entries, small skeletons and the manifest.
   * Default `zstd`. Shared parts are always stored.
   */
  compression?: Compression;
  /** Level for plain entries (zstd default 7, deflate default 6). Deflate is 0..9. */
  level?: number;
  /**
   * Store each file's SHA-256 in Extra Field `0x014E`, the NZP1 header and the
   * manifest. Off unless a Merkle root is being recorded.
   */
  sha256?: boolean;
  /** Record each file's SHA-256 so an archive Merkle root can be calculated from it. */
  merkle?: boolean;
  /**
   * Part-prune PDF stream bodies. Default true. Set false to store each PDF as
   * a plain file.
   */
  pdf?: boolean;
  /**
   * Unpack Deflate/Flate members via zlib-exact / preflate into the solid pack
   * (`matchMode` 0x04). Default true. When false, only PART_CRC32 sharing is used.
   */
  unpack?: boolean;
  /** Worker threads for preflate (default: min(8, cpus-1)). */
  threads?: number;
  /** Max compressed member size considered for unpack (default 64 MiB). */
  maxMemberBytes?: number;
  /** Max inflated size per member (default 256 MiB). */
  maxInflatedBytes?: number;
  onEntry?: (entry: ManifestEntry) => void;
  onProgress?: (progress: CreateProgress) => void;
}

export interface CreateResult {
  path: string;
  manifest: PruneManifest;
  archiveSize: number;
  inputBytes: number;
  /** Shared parts saved once under `META-INF/PRUNE/ITEMS/`. */
  prunedItems: number;
  prunedItemBytes: number;
  /** Bytes of `NZP1` payloads (Restoration Tables plus skeletons). */
  skeletonBytes: number;
  /** Bytes of inputs stored as plain entries, after compression. */
  plainBytes: number;
}

interface PlannedInput {
  input: InputFile;
  path: string;
  layout: PartLayout | null;
  reason?: string;
  unpacked?: UnpackedCut[];
}

export async function createPrunedArchive(
  outPath: string,
  files: readonly FileInput[],
  opts: CreateOptions = {}
): Promise<CreateResult> {
  const inputs = resolveInputs(files);
  const tempDir = mkdtempSync(join(dirname(outPath), `.prune-tmp-${process.pid}-`));
  const tmpOutPath = `${outPath}.tmp.${process.pid}`;
  let pool: PreflatePool | null = null;
  try {
    const catalog = new PartCatalog();
    const pdf = opts.pdf !== false;
    const unpack = opts.unpack !== false;
    const limits = resolveGuardrails({
      maxMemberBytes: opts.maxMemberBytes,
      maxInflatedBytes: opts.maxInflatedBytes,
    });
    opts.onProgress?.({ phase: 'scan', ratio: 0 });
    const planned: PlannedInput[] = inputs.map((input, i) => {
      const path = materialize(input, join(tempDir, `in-${i}.bin`));
      const { layout, reason } = planLayout(path, { pdf });
      for (const part of layout?.parts ?? []) {
        catalog.record(part.type, part.crc32, part.compressedSize, part.size, part.method);
      }
      opts.onProgress?.({
        phase: 'scan',
        ratio: (i + 1) / Math.max(inputs.length, 1),
        file: input.name,
      });
      return { input, path, layout, reason };
    });
    const flateStore = new FlateChunkStore();
    if (unpack) {
      pool = createPreflatePool(opts.threads);
      opts.onProgress?.({ phase: 'unpack', ratio: 0 });
      for (let i = 0; i < planned.length; i++) {
        const p = planned[i]!;
        if (!p.layout) continue;
        const size = statSync(p.path).size;
        if (size > MAX_FLATE_PDF) continue;
        const data = readFileSync(p.path);
        if (p.layout.container === 'pdf' && pdf) {
          const cuts = planPdfFlate(data, p.layout.parts, flateStore);
          if (cuts.length > 0) {
            p.unpacked = cuts.map(
              (c): UnpackedCut => ({
                dataStart: c.cutStart,
                dataEnd: c.cutEnd,
                name: c.name,
                type: c.type,
                method: 8,
                kind: c.kind,
                presetId: c.presetId,
                reconBlob: c.reconBlob,
                pieces: c.pieces,
                compressedSize: c.deflateLength,
                uncompressedSize: c.inflatedSize,
                crc32: c.deflateCrc,
                duplicatePieces: c.duplicatePieces,
                duplicateBytes: c.duplicateBytes,
                zlibHeader: true,
              })
            );
          }
        } else if (p.layout.container === 'zip') {
          const cuts = planZipUnpack(data, p.layout, flateStore, limits, pool);
          if (cuts.length > 0) p.unpacked = cuts;
        }
        opts.onProgress?.({
          phase: 'unpack',
          ratio: (i + 1) / Math.max(planned.length, 1),
          file: p.input.name,
        });
      }
    }

    const writer = new StreamingZipWriter(tmpOutPath);
    const createdAt = new Date();
    const compression = opts.compression ?? 'zstd';
    const level = opts.level ?? defaultPlainLevel(compression);
    assertCompressionLevel(compression, level);
    const state: WriteState = {
      writer,
      catalog,
      tempDir,
      createdAt,
      compression,
      level,
      recordSha256: opts.sha256 === true || opts.merkle === true,
      items: new Map(),
      itemDigests: new Map(),
      totals: { inputBytes: 0, prunedItemBytes: 0, skeletonBytes: 0, plainBytes: 0 },
    };
    const entries: ManifestEntry[] = [];
    try {
      opts.onProgress?.({ phase: 'write', ratio: 0 });
      for (let i = 0; i < planned.length; i++) {
        const p = planned[i]!;
        const shared = p.layout?.parts.some((part) => catalog.isDuplicate(part.type, part.crc32));
        const entry =
          p.unpacked && p.unpacked.length > 0
            ? writeUnpackedEntry(state, p.input, p.path, p.layout!, p.unpacked)
            : p.layout && shared
              ? writePartsEntry(state, p.input, p.path, p.layout)
              : await writePlainEntry(state, p.input, p.path, p.reason ?? 'no shared parts');
        entries.push(entry);
        opts.onEntry?.(entry);
        opts.onProgress?.({
          phase: 'write',
          ratio: (i + 1) / Math.max(planned.length, 1),
          file: p.input.name,
        });
      }

      const flatePack = writeSolidPack(state, flateStore);
      const useV3 = Boolean(flatePack);
      const manifest: PruneManifest = {
        format: MANIFEST_FORMAT,
        version: useV3 ? MANIFEST_VERSION_V3 : MANIFEST_VERSION,
        tool: `neozip-prune ${VERSION}`,
        createdAt: createdAt.toISOString(),
        method: PRUNE_METHOD,
        matchMode: useV3 ? MATCH_MODE.UNPACKED_SOLID : MATCH_MODE.PART_CRC32,
        ...(state.recordSha256 ? { hash: 'sha256' as const } : {}),
        prunedItems: [...state.items.values()],
        ...(flatePack ? { flatePack } : {}),
        entries,
      };
      const manifestRaw = encodeManifest(manifest);
      writer.writeBufferEntry({
        name: MANIFEST_NAME,
        data: compressSync(manifestRaw, state.compression, strongLevel(state.compression), {
          checksum: true,
        }),
        method: compressionMethod(state.compression),
        crc32: zlibCrc32(manifestRaw),
        uncompressedSize: manifestRaw.length,
        mtime: createdAt,
      });
      writer.finish();

      if (opts.verify !== false) {
        opts.onProgress?.({ phase: 'verify', ratio: 0 });
        const v = await verifyPrunedArchive(tmpOutPath);
        const failed = v.entries.find((e) => !e.ok);
        if (failed) throw new Error(`verify failed: ${failed.name}: ${failed.error}`);
        opts.onProgress?.({ phase: 'verify', ratio: 1 });
      }
      renameSync(tmpOutPath, outPath);

      return {
        path: outPath,
        manifest,
        archiveSize: statSync(outPath).size,
        inputBytes: state.totals.inputBytes,
        prunedItems: state.items.size,
        prunedItemBytes: state.totals.prunedItemBytes,
        skeletonBytes: state.totals.skeletonBytes,
        plainBytes: state.totals.plainBytes,
      };
    } catch (err) {
      writer.close();
      rmSync(tmpOutPath, { force: true });
      throw err;
    }
  } finally {
    await pool?.close().catch(() => undefined);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

/** Inputs given as buffers are written to temp files so both passes read through descriptors. */
function materialize(input: InputFile, tempPath: string): string {
  if (input.path) return input.path;
  if (!input.data) throw new Error(`no data or path for ${input.name}`);
  const fd = openSync(tempPath, 'w');
  try {
    writeSync(fd, input.data, 0, input.data.length, 0);
  } finally {
    closeSync(fd);
  }
  return tempPath;
}

interface WriteState {
  writer: StreamingZipWriter;
  catalog: PartCatalog;
  tempDir: string;
  createdAt: Date;
  compression: Compression;
  level: number;
  /** Write file SHA-256 into the archive. Shared-part digests stay in memory either way. */
  recordSha256: boolean;
  items: Map<string, PrunedDataItem>;
  /** SHA-256 of each saved item's stored bytes, so a CRC-32 collision is never merged. */
  itemDigests: Map<string, Buffer>;
  totals: {
    inputBytes: number;
    prunedItemBytes: number;
    skeletonBytes: number;
    plainBytes: number;
  };
}

function writePartsEntry(
  state: WriteState,
  input: InputFile,
  path: string,
  layout: PartLayout
): ManifestEntry {
  const mtime = input.mtime ?? (input.path ? statSync(input.path).mtime : state.createdAt);
  const fd = openSync(path, 'r');
  const skeletonPath = join(state.tempDir, 'skeleton.bin');
  const skelFd = openSync(skeletonPath, 'w+');
  try {
    const fileSize = layout.fileSize;
    state.totals.inputBytes += fileSize;
    const restorationTable: RestorationTableEntry[] = [];
    const stats: PartStats = {
      container: layout.container,
      parts: layout.parts.length,
      duplicateParts: 0,
      duplicateBytes: 0,
      keptDuplicates: 0,
    };
    let fileCrc = 0;
    const fileSha = state.recordSha256 ? createHash('sha256') : null;
    let skelOffset = 0;
    let cursor = 0;

    const writeSkel = (chunk: Buffer): void => {
      for (let p = 0; p < chunk.length;) {
        const n = writeSync(skelFd, chunk, p, chunk.length - p, skelOffset);
        p += n;
        skelOffset += n;
      }
    };
    const hashFile = (chunk: Buffer): void => {
      fileCrc = zlibCrc32(chunk, fileCrc);
      fileSha?.update(chunk);
    };
    const keepSlice = (start: number, len: number): void => {
      copyFdSlice(fd, start, len, (chunk) => {
        hashFile(chunk);
        writeSkel(chunk);
      });
    };

    for (const m of layout.parts) {
      const partType = m.type;
      if (m.dataStart > cursor) keepSlice(cursor, m.dataStart - cursor);
      cursor = m.dataEnd;
      const len = m.dataEnd - m.dataStart;

      const key = formatPartKey(partType, m.crc32);
      const shared = state.catalog.isDuplicate(partType, m.crc32);
      const item = state.items.get(key);
      const sameStored =
        !item ||
        (item.method === m.method &&
          item.compressedSize === m.compressedSize &&
          item.uncompressedSize === m.size);
      if (!shared || !sameStored) {
        if (shared) stats.keptDuplicates++;
        keepSlice(m.dataStart, len);
        continue;
      }

      const partSha = createHash('sha256');
      let partCrc = 0;
      copyFdSlice(fd, m.dataStart, len, (chunk) => {
        hashFile(chunk);
        partSha.update(chunk);
        partCrc = zlibCrc32(chunk, partCrc);
      });
      const digest = partSha.digest();
      if (!item) {
        const storeName = prunedItemEntryName(partType, m.crc32);
        state.writer.writeStreamedEntry({
          name: storeName,
          srcFd: fd,
          srcOffset: m.dataStart,
          srcLength: len,
          method: PRUNE_ITEM_METHOD,
          crc32: partCrc,
          uncompressedSize: len,
          mtime: state.createdAt,
          extra: pruneMethodExtra(0),
        });
        state.items.set(key, {
          type: partType,
          crc32: m.crc32 >>> 0,
          storeName,
          method: m.method,
          compressedSize: m.compressedSize,
          uncompressedSize: m.size,
          refCount: 1,
        });
        state.itemDigests.set(key, digest);
        state.totals.prunedItemBytes += len;
      } else if (digest.equals(state.itemDigests.get(key)!)) {
        item.refCount++;
        stats.duplicateParts++;
        stats.duplicateBytes += len;
      } else {
        stats.keptDuplicates++;
        copyFdSlice(fd, m.dataStart, len, writeSkel);
        continue;
      }
      restorationTable.push({
        name: m.name,
        type: partType,
        crc32: m.crc32 >>> 0,
        skeletonOffset: skelOffset,
        compressedSize: m.compressedSize,
        uncompressedSize: m.size,
        method: m.method,
      });
    }
    if (cursor < fileSize) keepSlice(cursor, fileSize - cursor);

    const digest = fileSha?.digest() ?? null;
    const prepared = prepareSkeleton(skelFd, skelOffset, state.compression);
    const header = encodeNzp1Header({
      matchMode: MATCH_MODE.PART_CRC32,
      skeletonCodec: prepared.codec,
      skeletonChunked: prepared.chunked,
      rebuiltSize: fileSize,
      rebuiltCrc32: fileCrc,
      rebuiltSha256: digest,
      restorationTable,
      skeletonSize: prepared.storedSize,
    });
    const storedSize = header.length + prepared.storedSize;
    state.totals.skeletonBytes += storedSize;
    const realMethod = prepared.codec === 'raw' ? 0 : compressionMethod(prepared.codec);
    const common = {
      name: input.name,
      method: PRUNE_METHOD,
      crc32: fileCrc,
      uncompressedSize: fileSize,
      mtime,
      extra: concatExtras(pruneMethodExtra(realMethod), digest ? sha256Extra(digest) : null),
    };
    if (prepared.bytes) {
      state.writer.writeBufferEntry({ ...common, data: Buffer.concat([header, prepared.bytes]) });
    } else {
      state.writer.writeStreamedEntry({
        ...common,
        prefix: header,
        srcFd: skelFd,
        srcOffset: 0,
        srcLength: skelOffset,
      });
    }
    return {
      name: input.name,
      size: fileSize,
      ...(digest ? { sha256: digest.toString('hex') } : {}),
      mode: 'parts' as const,
      storedSize,
      stats,
      restoredParts: restorationTable,
    };
  } finally {
    closeSync(skelFd);
    rmSync(skeletonPath, { force: true });
    closeSync(fd);
  }
}

function overlaps(start: number, end: number, otherStart: number, otherEnd: number): boolean {
  return start < otherEnd && otherStart < end;
}

function manifestRestoration(row: RestorationTableEntry): RestorationTableEntry {
  if (!row.pieces) return row;
  const copy: RestorationTableEntry = { ...row, flatePieces: row.pieces.length };
  delete copy.pieces;
  if (row.reconBlob) {
    copy.reconBytes = row.reconBlob.length;
    delete copy.reconBlob;
  }
  return copy;
}

/**
 * Document whose Deflate/Flate bodies are rebuilt from the NZFP v2 solid pack
 * (`matchMode` 0x04). Shared stored parts are still spliced via ITEMS.
 */
function writeUnpackedEntry(
  state: WriteState,
  input: InputFile,
  path: string,
  layout: PartLayout,
  cuts: readonly UnpackedCut[]
): ManifestEntry {
  const mtime = input.mtime ?? (input.path ? statSync(input.path).mtime : state.createdAt);
  const fd = openSync(path, 'r');
  const skeletonPath = join(state.tempDir, 'skeleton.bin');
  const skelFd = openSync(skeletonPath, 'w+');
  try {
    const fileSize = layout.fileSize;
    state.totals.inputBytes += fileSize;
    const stats: PartStats = {
      container: layout.container,
      parts: layout.parts.length,
      duplicateParts: cuts.reduce((n, c) => n + c.duplicatePieces, 0),
      duplicateBytes: cuts.reduce((n, c) => n + c.duplicateBytes, 0),
      keptDuplicates: 0,
    };
    const regions: { start: number; end: number; restore: RestorationTableEntry }[] = cuts.map(
      (c) => ({
        start: c.dataStart,
        end: c.dataEnd,
        restore: {
          name: c.name,
          type: c.type,
          crc32: c.crc32,
          skeletonOffset: 0,
          compressedSize: c.compressedSize,
          uncompressedSize: c.uncompressedSize,
          method: c.method,
          kind: c.kind,
          presetId: c.presetId,
          reconBlob: c.reconBlob,
          pieces: c.pieces,
        },
      })
    );

    for (const m of layout.parts) {
      if (cuts.some((c) => overlaps(m.dataStart, m.dataEnd, c.dataStart, c.dataEnd))) continue;
      if (!state.catalog.isDuplicate(m.type, m.crc32)) continue;
      const key = formatPartKey(m.type, m.crc32);
      const item = state.items.get(key);
      const len = m.dataEnd - m.dataStart;
      const sameStored =
        !item ||
        (item.method === m.method &&
          item.compressedSize === m.compressedSize &&
          item.uncompressedSize === m.size);
      if (!sameStored) {
        stats.keptDuplicates++;
        continue;
      }
      const partSha = createHash('sha256');
      let partCrc = 0;
      copyFdSlice(fd, m.dataStart, len, (chunk) => {
        partSha.update(chunk);
        partCrc = zlibCrc32(chunk, partCrc);
      });
      const digest = partSha.digest();
      if (!item) {
        const storeName = prunedItemEntryName(m.type, m.crc32);
        state.writer.writeStreamedEntry({
          name: storeName,
          srcFd: fd,
          srcOffset: m.dataStart,
          srcLength: len,
          method: PRUNE_ITEM_METHOD,
          crc32: partCrc,
          uncompressedSize: len,
          mtime: state.createdAt,
          extra: pruneMethodExtra(0),
        });
        state.items.set(key, {
          type: m.type,
          crc32: m.crc32 >>> 0,
          storeName,
          method: m.method,
          compressedSize: m.compressedSize,
          uncompressedSize: m.size,
          refCount: 1,
        });
        state.itemDigests.set(key, digest);
        state.totals.prunedItemBytes += len;
      } else if (digest.equals(state.itemDigests.get(key)!)) {
        item.refCount++;
        stats.duplicateParts++;
        stats.duplicateBytes += len;
      } else {
        stats.keptDuplicates++;
        continue;
      }
      regions.push({
        start: m.dataStart,
        end: m.dataEnd,
        restore: {
          name: m.name,
          type: m.type,
          crc32: m.crc32 >>> 0,
          skeletonOffset: 0,
          compressedSize: m.compressedSize,
          uncompressedSize: m.size,
          method: m.method,
          kind: 0,
        },
      });
    }
    regions.sort((a, b) => a.start - b.start);
    for (let i = 1; i < regions.length; i++) {
      if (regions[i]!.start < regions[i - 1]!.end) {
        throw new Error(`${input.name}: overlapping unpack cuts`);
      }
    }

    let fileCrc = 0;
    const fileSha = state.recordSha256 ? createHash('sha256') : null;
    let skelOffset = 0;
    const writeSkel = (chunk: Buffer): void => {
      for (let p = 0; p < chunk.length;) {
        const n = writeSync(skelFd, chunk, p, chunk.length - p, skelOffset);
        p += n;
        skelOffset += n;
      }
    };
    const hashFile = (chunk: Buffer): void => {
      fileCrc = zlibCrc32(chunk, fileCrc);
      fileSha?.update(chunk);
    };
    const keepSlice = (start: number, len: number): void => {
      copyFdSlice(fd, start, len, (chunk) => {
        hashFile(chunk);
        writeSkel(chunk);
      });
    };
    const restorationTable: RestorationTableEntry[] = [];
    let cursor = 0;
    for (const region of regions) {
      if (region.start > cursor) keepSlice(cursor, region.start - cursor);
      copyFdSlice(fd, region.start, region.end - region.start, hashFile);
      restorationTable.push({ ...region.restore, skeletonOffset: skelOffset });
      cursor = region.end;
    }
    if (cursor < fileSize) keepSlice(cursor, fileSize - cursor);

    const digest = fileSha?.digest() ?? null;
    const prepared = prepareSkeleton(skelFd, skelOffset, state.compression);
    const header = encodeNzp1Header({
      matchMode: MATCH_MODE.UNPACKED_SOLID,
      skeletonCodec: prepared.codec,
      skeletonChunked: prepared.chunked,
      rebuiltSize: fileSize,
      rebuiltCrc32: fileCrc,
      rebuiltSha256: digest,
      restorationTable,
      skeletonSize: prepared.storedSize,
    });
    const storedSize = header.length + prepared.storedSize;
    state.totals.skeletonBytes += storedSize;
    const realMethod = prepared.codec === 'raw' ? 0 : compressionMethod(prepared.codec);
    const common = {
      name: input.name,
      method: PRUNE_METHOD,
      crc32: fileCrc,
      uncompressedSize: fileSize,
      mtime,
      extra: concatExtras(pruneMethodExtra(realMethod), digest ? sha256Extra(digest) : null),
    };
    if (prepared.bytes) {
      state.writer.writeBufferEntry({ ...common, data: Buffer.concat([header, prepared.bytes]) });
    } else {
      state.writer.writeStreamedEntry({
        ...common,
        prefix: header,
        srcFd: skelFd,
        srcOffset: 0,
        srcLength: skelOffset,
      });
    }
    return {
      name: input.name,
      size: fileSize,
      ...(digest ? { sha256: digest.toString('hex') } : {}),
      mode: 'parts' as const,
      storedSize,
      stats,
      restoredParts: restorationTable.map(manifestRestoration),
    };
  } finally {
    closeSync(skelFd);
    rmSync(skeletonPath, { force: true });
    closeSync(fd);
  }
}

function writeSolidPack(state: WriteState, store: FlateChunkStore): FlatePackInfo | undefined {
  if (store.chunks.length === 0) return undefined;
  const data = encodeSolidPack(store.chunks);
  state.writer.writeBufferEntry({
    name: FLATE_PACK_NAME,
    data,
    method: 0,
    mtime: state.createdAt,
  });
  return {
    storeName: FLATE_PACK_NAME,
    method: 0,
    compressedSize: data.length,
    uncompressedSize: store.rawBytes,
    chunks: store.chunks.length,
  };
}

async function writePlainEntry(
  state: WriteState,
  input: InputFile,
  path: string,
  reason: string | undefined
): Promise<ManifestEntry> {
  const mtime = input.mtime ?? (input.path ? statSync(input.path).mtime : state.createdAt);
  const compressedPath = join(state.tempDir, 'plain.bin');
  let crc = 0;
  let size = 0;
  const sha = state.recordSha256 ? createHash('sha256') : null;
  try {
    await pipeline(
      createReadStream(path),
      async function* (source: AsyncIterable<Buffer>) {
        for await (const chunk of source) {
          crc = zlibCrc32(chunk, crc);
          sha?.update(chunk);
          size += chunk.length;
          yield chunk;
        }
      },
      compressStream(state.compression, state.level),
      createWriteStream(compressedPath)
    );
    const digest = sha?.digest() ?? null;
    const fd = openSync(compressedPath, 'r');
    try {
      const storedSize = fstatSync(fd).size;
      state.writer.writeStreamedEntry({
        name: input.name,
        srcFd: fd,
        srcOffset: 0,
        srcLength: storedSize,
        method: compressionMethod(state.compression),
        crc32: crc,
        uncompressedSize: size,
        mtime,
        ...(digest ? { extra: sha256Extra(digest) } : {}),
      });
      state.totals.inputBytes += size;
      state.totals.plainBytes += storedSize;
      return {
        name: input.name,
        size,
        ...(digest ? { sha256: digest.toString('hex') } : {}),
        mode: 'plain' as const,
        storedSize,
        ...(reason ? { reason } : {}),
      };
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(compressedPath, { force: true });
  }
}
