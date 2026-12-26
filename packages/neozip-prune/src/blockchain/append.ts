/**
 * Append (or replace) one stored entry at the end of an existing ZIP, in place.
 *
 * Only the tail of the file is touched: the new local entry is written where the old
 * central directory started, followed by the old central-directory records (copied
 * byte-for-byte, so extra fields such as the prune 0x034E / 0x014E survive) plus one new
 * record, and a fresh end-of-central-directory. Entry data is never read, recompressed or
 * held in memory, so there is no archive size limit. ZIP64 archives are supported.
 *
 * Replacing an entry (`removeNames`, or an existing entry with the same name) is only
 * allowed when those entries sit at the very end of the archive, which is where proof
 * sidecars are always written. A failed write rolls the tail back.
 */

import * as fs from 'fs';
import { crc32 as zlibCrc32 } from 'zlib';

const SIG_LFH = 0x04034b50;
const SIG_CD = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_LOCATOR64 = 0x07064b50;
const MAX_U32 = 0xffffffff;
const MAX_U16 = 0xffff;

function crc32(buf: Buffer): number {
  return zlibCrc32(buf) >>> 0;
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

function toNumber(value: bigint, what: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`${what} is too large`);
  return Number(value);
}

function readAt(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, buf, done, length - done, position + done);
    if (n === 0) throw new Error('Unexpected end of file while reading the archive');
    done += n;
  }
  return buf;
}

interface EndRecords {
  zip64: boolean;
  cdOffset: number;
  cdSize: number;
  comment: Buffer;
}

function readEndRecords(fd: number, fileSize: number): EndRecords {
  const span = Math.min(fileSize, 22 + MAX_U16);
  const tail = readAt(fd, fileSize - span, span);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) !== SIG_EOCD) continue;
    if (i + 22 + tail.readUInt16LE(i + 20) === tail.length) {
      at = i;
      break;
    }
  }
  if (at < 0) throw new Error('Not a ZIP archive: end of central directory not found');

  const eocdPos = fileSize - span + at;
  const comment = Buffer.from(tail.subarray(at + 22, at + 22 + tail.readUInt16LE(at + 20)));
  let cdSize = tail.readUInt32LE(at + 12);
  let cdOffset = tail.readUInt32LE(at + 16);
  let zip64 = false;

  if (eocdPos >= 20) {
    const locator = readAt(fd, eocdPos - 20, 20);
    if (locator.readUInt32LE(0) === SIG_LOCATOR64) {
      zip64 = true;
      const record = readAt(fd, toNumber(locator.readBigUInt64LE(8), 'ZIP64 record offset'), 56);
      if (record.readUInt32LE(0) !== SIG_EOCD64)
        throw new Error('Invalid ZIP64 end of central directory');
      cdSize = toNumber(record.readBigUInt64LE(40), 'Central directory size');
      cdOffset = toNumber(record.readBigUInt64LE(48), 'Central directory offset');
    }
  }
  if (!zip64 && (cdSize === MAX_U32 || cdOffset === MAX_U32)) {
    throw new Error('Invalid ZIP: ZIP64 values without a ZIP64 end of central directory');
  }
  return { zip64, cdOffset, cdSize, comment };
}

interface CentralRecord {
  bytes: Buffer;
  name: string;
  /** Offset of the entry's local header */
  offset: number;
}

function zip64LocalOffset(extra: Buffer, csize32: number, usize32: number): number {
  let p = 0;
  while (p + 4 <= extra.length) {
    const id = extra.readUInt16LE(p);
    const size = extra.readUInt16LE(p + 2);
    if (id === 0x0001) {
      let q = p + 4;
      if (usize32 === MAX_U32) q += 8;
      if (csize32 === MAX_U32) q += 8;
      return toNumber(extra.readBigUInt64LE(q), 'Local header offset');
    }
    p += 4 + size;
  }
  throw new Error('Invalid ZIP: missing ZIP64 extra field for a large offset');
}

function parseCentralDirectory(cd: Buffer): CentralRecord[] {
  const records: CentralRecord[] = [];
  let p = 0;
  while (p < cd.length) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CD)
      throw new Error('Corrupt central directory');
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const total = 46 + nameLen + extraLen + commentLen;
    if (p + total > cd.length) throw new Error('Corrupt central directory');
    let offset = cd.readUInt32LE(p + 42);
    if (offset === MAX_U32) {
      offset = zip64LocalOffset(
        cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen),
        cd.readUInt32LE(p + 20),
        cd.readUInt32LE(p + 24)
      );
    }
    records.push({
      bytes: cd.subarray(p, p + total),
      name: cd.toString('utf8', p + 46, p + 46 + nameLen),
      offset,
    });
    p += total;
  }
  return records;
}

function buildEndRecords(
  entryCount: number,
  cdOffset: number,
  cdSize: number,
  comment: Buffer,
  forceZip64: boolean
): Buffer {
  const needZip64 = forceZip64 || entryCount >= MAX_U16 || cdOffset >= MAX_U32 || cdSize >= MAX_U32;
  const parts: Buffer[] = [];

  if (needZip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(SIG_EOCD64, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(entryCount), 24);
    record.writeBigUInt64LE(BigInt(entryCount), 32);
    record.writeBigUInt64LE(BigInt(cdSize), 40);
    record.writeBigUInt64LE(BigInt(cdOffset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(SIG_LOCATOR64, 0);
    locator.writeBigUInt64LE(BigInt(cdOffset + cdSize), 8);
    locator.writeUInt32LE(1, 16);
    parts.push(record, locator);
  }

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(needZip64 ? MAX_U16 : entryCount, 8);
  eocd.writeUInt16LE(needZip64 ? MAX_U16 : entryCount, 10);
  eocd.writeUInt32LE(needZip64 ? MAX_U32 : cdSize, 12);
  eocd.writeUInt32LE(needZip64 ? MAX_U32 : cdOffset, 16);
  eocd.writeUInt16LE(comment.length, 20);
  parts.push(eocd, comment);
  return Buffer.concat(parts);
}

interface NewEntry {
  name: string;
  data: Buffer;
}

function buildEntry(entry: NewEntry, offset: number): { local: Buffer; record: Buffer } {
  const nameBuf = Buffer.from(entry.name, 'utf8');
  const crc = crc32(entry.data);
  const { time, date } = dosDateTime(new Date());

  const local = Buffer.alloc(30);
  local.writeUInt32LE(SIG_LFH, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(entry.data.length, 18);
  local.writeUInt32LE(entry.data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);

  const bigOffset = offset >= MAX_U32;
  const extra = Buffer.alloc(bigOffset ? 12 : 0);
  if (bigOffset) {
    extra.writeUInt16LE(0x0001, 0);
    extra.writeUInt16LE(8, 2);
    extra.writeBigUInt64LE(BigInt(offset), 4);
  }
  const record = Buffer.alloc(46);
  record.writeUInt32LE(SIG_CD, 0);
  record.writeUInt16LE(bigOffset ? 45 : 20, 4);
  record.writeUInt16LE(bigOffset ? 45 : 20, 6);
  record.writeUInt16LE(0x0800, 8);
  record.writeUInt16LE(0, 10);
  record.writeUInt16LE(time, 12);
  record.writeUInt16LE(date, 14);
  record.writeUInt32LE(crc, 16);
  record.writeUInt32LE(entry.data.length, 20);
  record.writeUInt32LE(entry.data.length, 24);
  record.writeUInt16LE(nameBuf.length, 28);
  record.writeUInt16LE(extra.length, 30);
  record.writeUInt32LE(bigOffset ? MAX_U32 : offset, 42);

  return {
    local: Buffer.concat([local, nameBuf, entry.data]),
    record: Buffer.concat([record, nameBuf, extra]),
  };
}

function rewriteTail(
  archivePath: string,
  add: NewEntry | null,
  removeNames: readonly string[]
): void {
  const fd = fs.openSync(archivePath, 'r+');
  const originalSize = fs.fstatSync(fd).size;
  let writePos = 0;
  let tail: Buffer | null = null;
  try {
    const end = readEndRecords(fd, originalSize);
    const records = parseCentralDirectory(readAt(fd, end.cdOffset, end.cdSize));

    const drop = new Set([...(add ? [add.name] : []), ...removeNames].map((n) => n.toLowerCase()));
    const removed = records.filter((r) => drop.has(r.name.toLowerCase()));
    const kept = records.filter((r) => !drop.has(r.name.toLowerCase()));
    if (!add && removed.length === 0) return;

    writePos = end.cdOffset;
    if (removed.length > 0) {
      const tailStart = Math.min(...removed.map((r) => r.offset));
      if (kept.some((r) => r.offset >= tailStart)) {
        throw new Error(
          `Cannot replace ${removed.map((r) => r.name).join(', ')}: it is not at the end of the archive`
        );
      }
      writePos = tailStart;
    }
    tail = readAt(fd, writePos, originalSize - writePos);

    const entry = add ? buildEntry(add, writePos) : null;
    const cdStart = writePos + (entry ? entry.local.length : 0);
    const newCd = Buffer.concat([...kept.map((r) => r.bytes), ...(entry ? [entry.record] : [])]);
    const endRecords = buildEndRecords(
      kept.length + (entry ? 1 : 0),
      cdStart,
      newCd.length,
      end.comment,
      end.zip64
    );

    const out = Buffer.concat([...(entry ? [entry.local] : []), newCd, endRecords]);
    fs.writeSync(fd, out, 0, out.length, writePos);
    fs.ftruncateSync(fd, writePos + out.length);
    fs.fsyncSync(fd);
  } catch (err) {
    if (tail) {
      try {
        fs.writeSync(fd, tail, 0, tail.length, writePos);
        fs.ftruncateSync(fd, originalSize);
      } catch {
        // the original error is the one to report
      }
    }
    throw err;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Add `data` as a stored entry named `name`. An existing entry with that name, and any in
 * `removeNames`, are dropped first; they must be the last entries in the archive.
 */
export function appendStoredEntry(
  archivePath: string,
  name: string,
  data: Buffer,
  removeNames: readonly string[] = []
): void {
  rewriteTail(archivePath, { name, data }, removeNames);
}

/**
 * Drop entries by name (case-insensitive; missing names are ignored). They must be the
 * last entries in the archive, like a replaced sidecar.
 */
export function removeTrailingEntries(archivePath: string, names: readonly string[]): void {
  rewriteTail(archivePath, null, names);
}
