/**
 * Pass 1 streaming ZIP Central Directory scanner.
 *
 * Reads only the End of Central Directory (EOCD), optional Zip64 EOCD, and
 * the Central Directory slice via a file descriptor — never loading the file
 * or any member payload into memory.
 */

import { closeSync, fstatSync, openSync, readSync } from 'fs';
import { classifyPrunePartType, type PrunePartType } from './classify';

export class ZipScanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipScanError';
  }
}

export interface ZipMember {
  name: string;
  method: number;
  flags: number;
  crc32: number;
  compressedSize: number;
  size: number;
  localOffset: number;
  /** First byte of the stored (compressed) data. */
  dataStart: number;
  /** End of the stored data (exclusive). */
  dataEnd: number;
}

export interface ZipLayout {
  fileSize: number;
  /** Members sorted by `dataStart`. */
  members: ZipMember[];
  /** Part type of each member, parallel to `members`. */
  partTypes: PrunePartType[];
  centralStart: number;
  centralEnd: number;
  eocdOffset: number;
  /**
   * Byte offset where the ZIP payload begins inside the file. Non-zero for
   * CRX3 (`Cr24` header). Bytes before this offset stay in the skeleton.
   */
  zipStart: number;
}

const SIG_LOCAL = 0x04034b50;
/** Chrome CRX3 magic (`Cr24`). */
const CRX_MAGIC = Buffer.from('Cr24', 'ascii');
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const ZIP64_EXTRA_ID = 0x0001;

export interface ScannedCdMember {
  name: string;
  partType: PrunePartType;
  method: number;
  flags: number;
  crc32: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

export interface ScannedZipDirectory {
  fileSize: number;
  members: ScannedCdMember[];
  centralStart: number;
  centralEnd: number;
  eocdOffset: number;
}

export interface ScannedPartKey {
  type: PrunePartType;
  crc32: number;
}

export interface ScannedPartEntry {
  type: PrunePartType;
  crc32: number;
  count: number;
  firstCompressedSize: number;
  uncompressedSize: number;
  method: number;
}

export function formatPartKey(type: PrunePartType, crc32: number): string {
  return `${type}:${(crc32 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Compact in-memory table populated during Pass 1 scanning.
 * Holds only `(partType, crc32)` and occurrence counts across all scanned files.
 */
export class PartCatalog {
  private readonly table = new Map<string, ScannedPartEntry>();

  record(
    type: PrunePartType,
    crc32: number,
    compressedSize = 0,
    uncompressedSize = 0,
    method = 8
  ): ScannedPartEntry {
    const key = formatPartKey(type, crc32);
    const existing = this.table.get(key);
    if (existing) {
      existing.count++;
      return existing;
    }
    const created: ScannedPartEntry = {
      type,
      crc32: crc32 >>> 0,
      count: 1,
      firstCompressedSize: compressedSize,
      uncompressedSize,
      method,
    };
    this.table.set(key, created);
    return created;
  }

  get(type: PrunePartType, crc32: number): ScannedPartEntry | undefined {
    return this.table.get(formatPartKey(type, crc32));
  }

  /** True when this `(type, crc32)` occurred more than once (or was pre-seeded). */
  isDuplicate(type: PrunePartType, crc32: number): boolean {
    const entry = this.get(type, crc32);
    return !!entry && entry.count > 1;
  }

  get size(): number {
    return this.table.size;
  }

  entries(): IterableIterator<ScannedPartEntry> {
    return this.table.values();
  }

  duplicates(): ScannedPartEntry[] {
    const out: ScannedPartEntry[] = [];
    for (const e of this.table.values()) {
      if (e.count > 1) out.push(e);
    }
    return out;
  }
}

function readSlice(fd: number, offset: number, length: number, what: string): Buffer {
  if (!Number.isSafeInteger(offset) || offset < 0 || length < 0) {
    throw new ZipScanError(`${what} at ${offset} has invalid range`);
  }
  const buf = Buffer.allocUnsafe(length);
  let pos = 0;
  while (pos < length) {
    const n = readSync(fd, buf, pos, length - pos, offset + pos);
    if (n <= 0) throw new ZipScanError(`${what} at ${offset} is truncated`);
    pos += n;
  }
  return buf;
}

function readU64(buf: Buffer, offset: number, what: string): number {
  if (offset < 0 || offset + 8 > buf.length) {
    throw new ZipScanError(`${what} at ${offset} is outside the buffer`);
  }
  const v = buf.readBigUInt64LE(offset);
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipScanError(`${what} is too large`);
  return Number(v);
}

function applyZip64(
  buf: Buffer,
  extraStart: number,
  extraEnd: number,
  fields: { size: number; compressedSize: number; localOffset: number }
): void {
  for (let i = extraStart; i + 4 <= extraEnd;) {
    const id = buf.readUInt16LE(i);
    const len = buf.readUInt16LE(i + 2);
    const body = i + 4;
    if (body + len > extraEnd) break;
    if (id === ZIP64_EXTRA_ID) {
      let p = body;
      const take = (what: string): number => {
        if (p + 8 > body + len) throw new ZipScanError(`Zip64 extra lacks ${what}`);
        const v = readU64(buf, p, what);
        p += 8;
        return v;
      };
      if (fields.size === 0xffffffff) fields.size = take('uncompressed size');
      if (fields.compressedSize === 0xffffffff) fields.compressedSize = take('compressed size');
      if (fields.localOffset === 0xffffffff) fields.localOffset = take('local header offset');
      return;
    }
    i = body + len;
  }
  if (
    fields.size === 0xffffffff ||
    fields.compressedSize === 0xffffffff ||
    fields.localOffset === 0xffffffff
  ) {
    throw new ZipScanError('saturated size or offset without a Zip64 extra field');
  }
}

/**
 * Offset of the embedded ZIP payload. Zero for a plain ZIP; after the CRX3
 * header for `.crx` files whose first four bytes are `Cr24`.
 */
export function zipPayloadOffsetFromFd(fd: number, fileSize: number): number {
  if (fileSize < 12) return 0;
  const head = readSlice(fd, 0, Math.min(16, fileSize), 'header');
  if (head.length >= 4 && head.subarray(0, 4).equals(CRX_MAGIC)) {
    const headerLen = head.readUInt32LE(8);
    const zipStart = 12 + headerLen;
    if (zipStart > 0 && zipStart + EOCD_SIZE <= fileSize) return zipStart;
  }
  return 0;
}

/**
 * Quick check whether a file on disk looks like a ZIP container without
 * loading the file into memory. Accepts plain ZIP and CRX3 (`Cr24` prefix).
 */
export function looksLikeZipFile(filePath: string): boolean {
  const fd = openSync(filePath, 'r');
  try {
    const size = fstatSync(fd).size;
    if (size < EOCD_SIZE) return false;
    const head = readSlice(fd, 0, Math.min(4, size), 'header');
    if (head.length >= 4 && head.readUInt32LE(0) === SIG_LOCAL) return true;
    if (head.length >= 4 && head.subarray(0, 4).equals(CRX_MAGIC)) {
      const zipStart = zipPayloadOffsetFromFd(fd, size);
      return zipStart > 0 && scanZipCentralDirectoryFromFd(fd, size, zipStart).members.length > 0;
    }
    return scanZipCentralDirectoryFromFd(fd, size).members.length > 0;
  } catch {
    return false;
  } finally {
    closeSync(fd);
  }
}

export function scanZipCentralDirectoryFromFd(
  fd: number,
  fileSize: number,
  zipStart = 0
): ScannedZipDirectory {
  if (fileSize - zipStart < EOCD_SIZE) {
    throw new ZipScanError('file is smaller than an EOCD record');
  }
  const tailLen = Math.min(fileSize - zipStart, EOCD_SIZE + MAX_COMMENT + 20);
  const tailOffset = fileSize - tailLen;
  const tail = readSlice(fd, tailOffset, tailLen, 'EOCD tail');

  let eocdRel = -1;
  const floor = Math.max(0, tail.length - EOCD_SIZE - MAX_COMMENT);
  for (let i = tail.length - EOCD_SIZE; i >= floor; i--) {
    if (tail.readUInt32LE(i) !== SIG_EOCD) continue;
    const commentLen = tail.readUInt16LE(i + 20);
    if (i + EOCD_SIZE + commentLen <= tail.length) {
      eocdRel = i;
      break;
    }
  }
  if (eocdRel < 0) throw new ZipScanError('no end-of-central-directory record');

  const eocdOffset = tailOffset + eocdRel;
  const disk = tail.readUInt16LE(eocdRel + 4);
  const cdDisk = tail.readUInt16LE(eocdRel + 6);
  let entries = tail.readUInt16LE(eocdRel + 10);
  let cdSize = tail.readUInt32LE(eocdRel + 12);
  let cdOffset = tail.readUInt32LE(eocdRel + 16);
  let limit = eocdOffset;

  if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const locOffset = eocdOffset - 20;
    if (locOffset < zipStart) throw new ZipScanError('missing Zip64 locator');
    const loc = readSlice(fd, locOffset, 20, 'Zip64 locator');
    if (loc.readUInt32LE(0) !== SIG_ZIP64_LOCATOR) {
      throw new ZipScanError('missing Zip64 locator');
    }
    const recOffset = readU64(loc, 8, 'Zip64 EOCD offset') + zipStart;
    if (recOffset + 56 > fileSize) throw new ZipScanError('Zip64 EOCD is outside the file');
    const rec = readSlice(fd, recOffset, 56, 'Zip64 EOCD');
    if (rec.readUInt32LE(0) !== SIG_ZIP64_EOCD) {
      throw new ZipScanError('bad Zip64 EOCD signature');
    }
    if (rec.readUInt32LE(16) !== 0 || rec.readUInt32LE(20) !== 0) {
      throw new ZipScanError('multi-disk archives are not supported');
    }
    entries = readU64(rec, 32, 'Zip64 entry count');
    cdSize = readU64(rec, 40, 'Zip64 central directory size');
    cdOffset = readU64(rec, 48, 'Zip64 central directory offset');
    limit = recOffset;
  } else if (disk !== 0 || cdDisk !== 0) {
    throw new ZipScanError('multi-disk archives are not supported');
  }

  // CD and local offsets inside the ZIP are relative to zipStart (0 for a plain ZIP).
  const cdAbs = cdOffset + zipStart;
  if (cdOffset < 0 || cdAbs + cdSize > limit) {
    throw new ZipScanError('central directory overlaps its end record');
  }

  const cdBuf = readSlice(fd, cdAbs, cdSize, 'central directory');
  const members: ScannedCdMember[] = [];
  let p = 0;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > cdBuf.length) {
      throw new ZipScanError('central directory is shorter than its entry count');
    }
    if (cdBuf.readUInt32LE(p) !== SIG_CENTRAL) {
      throw new ZipScanError(`bad central header at ${cdAbs + p}`);
    }
    const flags = cdBuf.readUInt16LE(p + 8);
    const method = cdBuf.readUInt16LE(p + 10);
    const crc32 = cdBuf.readUInt32LE(p + 16);
    const nameLen = cdBuf.readUInt16LE(p + 28);
    const extraLen = cdBuf.readUInt16LE(p + 30);
    const commentLen = cdBuf.readUInt16LE(p + 32);
    const next = p + 46 + nameLen + extraLen + commentLen;
    if (next > cdBuf.length) {
      throw new ZipScanError(`central header at ${cdAbs + p} runs past the directory`);
    }
    const fields = {
      compressedSize: cdBuf.readUInt32LE(p + 20),
      size: cdBuf.readUInt32LE(p + 24),
      localOffset: cdBuf.readUInt32LE(p + 42),
    };
    applyZip64(cdBuf, p + 46 + nameLen, p + 46 + nameLen + extraLen, fields);
    const name = cdBuf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen);
    members.push({
      name,
      partType: classifyPrunePartType(name),
      method,
      flags,
      crc32,
      compressedSize: fields.compressedSize,
      size: fields.size,
      localOffset: fields.localOffset + zipStart,
    });
    p = next;
  }
  if (p !== cdBuf.length) {
    throw new ZipScanError('central directory size does not match its entries');
  }

  members.sort((a, b) => a.localOffset - b.localOffset);
  return {
    fileSize,
    members,
    centralStart: cdAbs,
    centralEnd: cdAbs + cdSize,
    eocdOffset,
  };
}

/**
 * Pass 1 scan of a single ZIP file's Central Directory without reading any
 * local headers or member payloads.
 */
export function scanZipCentralDirectoryFromFile(filePath: string): ScannedZipDirectory {
  const fd = openSync(filePath, 'r');
  try {
    const fileSize = fstatSync(fd).size;
    return scanZipCentralDirectoryFromFd(fd, fileSize, zipPayloadOffsetFromFd(fd, fileSize));
  } finally {
    closeSync(fd);
  }
}

/**
 * Full layout scan from a file descriptor: reads the Central Directory and each
 * 30-byte Local File Header to determine exact `[dataStart, dataEnd)` ranges,
 * without reading any member payload bytes.
 */
export function scanZipLayoutFromFd(fd: number, fileSize: number): ZipLayout {
  const zipStart = zipPayloadOffsetFromFd(fd, fileSize);
  const cd = scanZipCentralDirectoryFromFd(fd, fileSize, zipStart);
  const members: ZipMember[] = [];
  for (const m of cd.members) {
    const lho = m.localOffset;
    if (lho < zipStart || lho + 30 > fileSize) {
      throw new ZipScanError(`local header of ${m.name} at ${lho} is outside the file`);
    }
    const lh = readSlice(fd, lho, 30, `local header of ${m.name}`);
    if (lh.readUInt32LE(0) !== SIG_LOCAL) {
      throw new ZipScanError(`bad local header for ${m.name}`);
    }
    const dataStart = lho + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
    const dataEnd = dataStart + m.compressedSize;
    if (dataEnd > cd.centralStart) {
      throw new ZipScanError(`data of ${m.name} runs into the central directory`);
    }
    members.push({
      name: m.name,
      method: m.method,
      flags: m.flags,
      crc32: m.crc32,
      compressedSize: m.compressedSize,
      size: m.size,
      localOffset: m.localOffset,
      dataStart,
      dataEnd,
    });
  }

  members.sort((a, b) => a.dataStart - b.dataStart || a.localOffset - b.localOffset);
  let prevEnd = zipStart;
  let prevHeader = -1;
  for (const m of members) {
    if (m.localOffset < prevEnd || m.localOffset === prevHeader) {
      throw new ZipScanError(`member ${m.name} overlaps another member`);
    }
    prevEnd = m.dataEnd;
    prevHeader = m.localOffset;
  }

  return {
    fileSize,
    members,
    partTypes: members.map((m) => classifyPrunePartType(m.name)),
    centralStart: cd.centralStart,
    centralEnd: cd.centralEnd,
    eocdOffset: cd.eocdOffset,
    zipStart,
  };
}

export function scanZipLayoutFromFile(filePath: string): ZipLayout {
  const fd = openSync(filePath, 'r');
  try {
    const fileSize = fstatSync(fd).size;
    return scanZipLayoutFromFd(fd, fileSize);
  } finally {
    closeSync(fd);
  }
}

/**
 * Pass 1 across a list of ZIP files: scans only Central Directories and returns
 * the compact `(partType, crc32)` catalog.
 */
export function scanZipFilesForPrune(
  filePaths: readonly string[],
  catalog = new PartCatalog()
): PartCatalog {
  for (const path of filePaths) {
    const cd = scanZipCentralDirectoryFromFile(path);
    for (const m of cd.members) {
      if (m.compressedSize === 0 && m.size === 0) continue;
      catalog.record(m.partType, m.crc32, m.compressedSize, m.size, m.method);
    }
  }
  return catalog;
}
