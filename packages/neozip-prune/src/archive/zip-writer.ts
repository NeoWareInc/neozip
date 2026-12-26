import { closeSync, openSync, readSync, writeSync } from 'fs';
import { crc32 as zlibCrc32 } from 'zlib';
import { isAscii } from './paths';

export const STREAM_CHUNK_SIZE = 64 * 1024;

function dateToDos(d: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const seconds = Math.floor(d.getSeconds() / 2);
  return {
    dosTime: ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f),
    dosDate: (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f),
  };
}

interface WrittenCdRecord {
  nameBytes: Buffer;
  utf8Flag: boolean;
  method: number;
  dosTime: number;
  dosDate: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  extra: Buffer;
}

/** Read `length` bytes at `offset` from `fd` and hand them over in 64 KiB pieces. */
export function copyFdSlice(
  fd: number,
  offset: number,
  length: number,
  onChunk: (chunk: Buffer) => void
): void {
  const buf = Buffer.allocUnsafe(Math.min(STREAM_CHUNK_SIZE, Math.max(1, length)));
  let remaining = length;
  let pos = offset;
  while (remaining > 0) {
    const toRead = Math.min(buf.length, remaining);
    const n = readSync(fd, buf, 0, toRead, pos);
    if (n <= 0) throw new Error(`unexpected EOF while streaming at offset ${pos}`);
    onChunk(buf.subarray(0, n));
    pos += n;
    remaining -= n;
  }
}

/** Read `length` bytes at `offset` from `fd` into one buffer. */
export function readFdSlice(fd: number, offset: number, length: number): Buffer {
  const out = Buffer.allocUnsafe(length);
  let pos = 0;
  while (pos < length) {
    const n = readSync(fd, out, pos, length - pos, offset + pos);
    if (n <= 0) throw new Error(`unexpected EOF reading at offset ${offset + pos}`);
    pos += n;
  }
  return out;
}

/** ZIP "version needed to extract": 6.3 for Zstandard, 4.5 for Zip64, 1.0 for stored, otherwise 2.0. */
function versionNeeded(method: number, zip64: boolean): number {
  if (method === 93) return 63;
  if (zip64) return 45;
  return method === 0 ? 10 : 20;
}

/**
 * Low-memory ZIP writer: writes each Local File Header, streams the entry body
 * from a buffer or another file descriptor, and writes the Central Directory,
 * Zip64 records and EOCD at the end.
 */
export class StreamingZipWriter {
  private readonly fd: number;
  private offset = 0;
  private readonly records: WrittenCdRecord[] = [];
  private closed = false;

  constructor(outPath: string) {
    this.fd = openSync(outPath, 'w');
  }

  private writeBytes(buf: Buffer): void {
    let pos = 0;
    while (pos < buf.length) {
      const n = writeSync(this.fd, buf, pos, buf.length - pos, this.offset);
      pos += n;
      this.offset += n;
    }
  }

  private record(opts: {
    name: string;
    method: number;
    crc32: number;
    compressedSize: number;
    uncompressedSize: number;
    mtime?: Date;
    extra?: Buffer;
  }): WrittenCdRecord {
    const { dosTime, dosDate } = dateToDos(opts.mtime ?? new Date());
    return {
      nameBytes: Buffer.from(opts.name, 'utf8'),
      utf8Flag: !isAscii(opts.name),
      method: opts.method,
      dosTime,
      dosDate,
      crc32: opts.crc32 >>> 0,
      compressedSize: opts.compressedSize,
      uncompressedSize: opts.uncompressedSize,
      localOffset: this.offset,
      extra: opts.extra ?? Buffer.alloc(0),
    };
  }

  private writeLocalHeader(rec: WrittenCdRecord): void {
    const need64 =
      rec.compressedSize >= 0xffffffff ||
      rec.uncompressedSize >= 0xffffffff ||
      rec.localOffset >= 0xffffffff;
    let localExtra = rec.extra;
    if (need64) {
      const z64 = Buffer.allocUnsafe(20);
      z64.writeUInt16LE(0x0001, 0);
      z64.writeUInt16LE(16, 2);
      z64.writeBigUInt64LE(BigInt(rec.uncompressedSize), 4);
      z64.writeBigUInt64LE(BigInt(rec.compressedSize), 12);
      localExtra = Buffer.concat([localExtra, z64]);
    }
    const lh = Buffer.allocUnsafe(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(versionNeeded(rec.method, need64), 4);
    lh.writeUInt16LE(rec.utf8Flag ? 0x0800 : 0, 6);
    lh.writeUInt16LE(rec.method, 8);
    lh.writeUInt16LE(rec.dosTime, 10);
    lh.writeUInt16LE(rec.dosDate, 12);
    lh.writeUInt32LE(rec.crc32 >>> 0, 14);
    lh.writeUInt32LE(need64 ? 0xffffffff : rec.compressedSize >>> 0, 18);
    lh.writeUInt32LE(need64 ? 0xffffffff : rec.uncompressedSize >>> 0, 22);
    lh.writeUInt16LE(rec.nameBytes.length, 26);
    lh.writeUInt16LE(localExtra.length, 28);
    this.writeBytes(lh);
    this.writeBytes(rec.nameBytes);
    if (localExtra.length > 0) this.writeBytes(localExtra);
  }

  writeBufferEntry(opts: {
    name: string;
    data: Buffer;
    method: number;
    crc32?: number;
    uncompressedSize?: number;
    mtime?: Date;
    extra?: Buffer;
  }): void {
    const rec = this.record({
      ...opts,
      crc32: opts.crc32 ?? zlibCrc32(opts.data),
      compressedSize: opts.data.length,
      uncompressedSize: opts.uncompressedSize ?? opts.data.length,
    });
    this.writeLocalHeader(rec);
    this.writeBytes(opts.data);
    this.records.push(rec);
  }

  /**
   * Write an entry whose stored payload is `prefix` followed by
   * `srcLength` bytes of `srcFd` at `srcOffset`, without loading the slice.
   */
  writeStreamedEntry(opts: {
    name: string;
    prefix?: Buffer;
    srcFd: number;
    srcOffset: number;
    srcLength: number;
    method: number;
    crc32: number;
    uncompressedSize: number;
    mtime?: Date;
    extra?: Buffer;
  }): void {
    const prefix = opts.prefix ?? Buffer.alloc(0);
    const rec = this.record({ ...opts, compressedSize: prefix.length + opts.srcLength });
    this.writeLocalHeader(rec);
    if (prefix.length > 0) this.writeBytes(prefix);
    copyFdSlice(opts.srcFd, opts.srcOffset, opts.srcLength, (chunk) => this.writeBytes(chunk));
    this.records.push(rec);
  }

  finish(): void {
    if (this.closed) return;
    const cdOffset = this.offset;
    for (const rec of this.records) {
      const need64 =
        rec.compressedSize >= 0xffffffff ||
        rec.uncompressedSize >= 0xffffffff ||
        rec.localOffset >= 0xffffffff;
      let cdExtra = rec.extra;
      if (need64) {
        const parts: Buffer[] = [];
        for (const v of [rec.uncompressedSize, rec.compressedSize, rec.localOffset]) {
          if (v < 0xffffffff) continue;
          const b = Buffer.allocUnsafe(8);
          b.writeBigUInt64LE(BigInt(v), 0);
          parts.push(b);
        }
        const body = Buffer.concat(parts);
        const hdr = Buffer.allocUnsafe(4);
        hdr.writeUInt16LE(0x0001, 0);
        hdr.writeUInt16LE(body.length, 2);
        cdExtra = Buffer.concat([cdExtra, hdr, body]);
      }
      const cd = Buffer.allocUnsafe(46);
      cd.writeUInt32LE(0x02014b50, 0);
      const version = versionNeeded(rec.method, need64);
      cd.writeUInt16LE(version, 4);
      cd.writeUInt16LE(version, 6);
      cd.writeUInt16LE(rec.utf8Flag ? 0x0800 : 0, 8);
      cd.writeUInt16LE(rec.method, 10);
      cd.writeUInt16LE(rec.dosTime, 12);
      cd.writeUInt16LE(rec.dosDate, 14);
      cd.writeUInt32LE(rec.crc32 >>> 0, 16);
      cd.writeUInt32LE(need64 ? 0xffffffff : rec.compressedSize >>> 0, 20);
      cd.writeUInt32LE(need64 ? 0xffffffff : rec.uncompressedSize >>> 0, 24);
      cd.writeUInt16LE(rec.nameBytes.length, 28);
      cd.writeUInt16LE(cdExtra.length, 30);
      cd.writeUInt16LE(0, 32);
      cd.writeUInt16LE(0, 34);
      cd.writeUInt16LE(0, 36);
      cd.writeUInt32LE(0, 38);
      cd.writeUInt32LE(need64 ? 0xffffffff : rec.localOffset >>> 0, 42);
      this.writeBytes(cd);
      this.writeBytes(rec.nameBytes);
      if (cdExtra.length > 0) this.writeBytes(cdExtra);
    }
    const cdSize = this.offset - cdOffset;
    const count = this.records.length;
    if (count >= 0xffff || cdSize >= 0xffffffff || cdOffset >= 0xffffffff) {
      const z64EocdOffset = this.offset;
      const z64 = Buffer.alloc(56);
      z64.writeUInt32LE(0x06064b50, 0);
      z64.writeBigUInt64LE(44n, 4);
      z64.writeUInt16LE(45, 12);
      z64.writeUInt16LE(45, 14);
      z64.writeBigUInt64LE(BigInt(count), 24);
      z64.writeBigUInt64LE(BigInt(count), 32);
      z64.writeBigUInt64LE(BigInt(cdSize), 40);
      z64.writeBigUInt64LE(BigInt(cdOffset), 48);
      this.writeBytes(z64);

      const loc = Buffer.alloc(20);
      loc.writeUInt32LE(0x07064b50, 0);
      loc.writeBigUInt64LE(BigInt(z64EocdOffset), 8);
      loc.writeUInt32LE(1, 16);
      this.writeBytes(loc);
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(Math.min(count, 0xffff), 8);
    eocd.writeUInt16LE(Math.min(count, 0xffff), 10);
    eocd.writeUInt32LE(cdSize >= 0xffffffff ? 0xffffffff : cdSize >>> 0, 12);
    eocd.writeUInt32LE(cdOffset >= 0xffffffff ? 0xffffffff : cdOffset >>> 0, 16);
    this.writeBytes(eocd);
    this.closed = true;
    closeSync(this.fd);
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      closeSync(this.fd);
    }
  }
}
