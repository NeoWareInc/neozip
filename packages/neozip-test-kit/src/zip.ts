import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipMemberSpec {
  name: string;
  data: Buffer;
  /** 0 = stored, 8 = deflate (default). */
  method?: 0 | 8;
  /** Deflate level (default zlib's). */
  level?: number;
  /** Write sizes and CRC in a data descriptor (general-purpose bit 3). */
  descriptor?: boolean;
  /** Declared CRC-32 instead of the real one, to simulate a collision. */
  crc32?: number;
}

export interface ZipBuildOptions {
  /** Bytes before the first local header (self-extractor stub). */
  prefix?: Buffer;
  comment?: string;
  /** Write Zip64 records and saturate the 32-bit fields. */
  zip64?: boolean;
  /** Fixed DOS time and date so builds are reproducible. */
  dosTime?: number;
  dosDate?: number;
}

export interface BuiltZip {
  data: Buffer;
  /** Data spans of each member, in input order. */
  spans: { name: string; start: number; end: number; crc32: number }[];
}

/** Build a small ZIP by hand, so tests control every structural detail. */
export function buildZip(members: ZipMemberSpec[], opts: ZipBuildOptions = {}): BuiltZip {
  const time = opts.dosTime ?? 0x6000;
  const date = opts.dosDate ?? 0x5b21;
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  const spans: BuiltZip['spans'] = [];
  let offset = 0;
  const push = (b: Buffer) => {
    parts.push(b);
    offset += b.length;
  };
  if (opts.prefix) push(opts.prefix);

  for (const m of members) {
    const method = m.method ?? 8;
    const stored = method === 8 ? deflateRawSync(m.data, m.level === undefined ? {} : { level: m.level }) : m.data;
    const crc = m.crc32 ?? crc32(m.data) >>> 0;
    const name = Buffer.from(m.name, 'utf8');
    const flags = (m.descriptor ? 0x8 : 0) | 0x800;
    const localOffset = offset;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(opts.zip64 ? 45 : 20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    if (!m.descriptor) {
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(stored.length, 18);
      local.writeUInt32LE(m.data.length, 22);
    }
    local.writeUInt16LE(name.length, 26);
    push(Buffer.concat([local, name]));
    spans.push({ name: m.name, start: offset, end: offset + stored.length, crc32: crc });
    push(stored);
    if (m.descriptor) {
      const dd = Buffer.alloc(16);
      dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(crc, 4);
      dd.writeUInt32LE(stored.length, 8);
      dd.writeUInt32LE(m.data.length, 12);
      push(dd);
    }

    let extra = Buffer.alloc(0);
    if (opts.zip64) {
      extra = Buffer.alloc(4 + 24);
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(m.data.length), 4);
      extra.writeBigUInt64LE(BigInt(stored.length), 12);
      extra.writeBigUInt64LE(BigInt(localOffset), 20);
    }
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(0x0314, 4);
    cd.writeUInt16LE(opts.zip64 ? 45 : 20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(opts.zip64 ? 0xffffffff : stored.length, 20);
    cd.writeUInt32LE(opts.zip64 ? 0xffffffff : m.data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(extra.length, 30);
    cd.writeUInt32LE(opts.zip64 ? 0xffffffff : localOffset, 42);
    central.push(Buffer.concat([cd, name, extra]));
  }

  const cdStart = offset;
  for (const c of central) push(c);
  const cdSize = offset - cdStart;

  if (opts.zip64) {
    const rec = Buffer.alloc(56);
    const recOffset = offset;
    rec.writeUInt32LE(0x06064b50, 0);
    rec.writeBigUInt64LE(44n, 4);
    rec.writeUInt16LE(45, 12);
    rec.writeUInt16LE(45, 14);
    rec.writeBigUInt64LE(BigInt(members.length), 24);
    rec.writeBigUInt64LE(BigInt(members.length), 32);
    rec.writeBigUInt64LE(BigInt(cdSize), 40);
    rec.writeBigUInt64LE(BigInt(cdStart), 48);
    push(rec);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0);
    loc.writeBigUInt64LE(BigInt(recOffset), 8);
    loc.writeUInt32LE(1, 16);
    push(loc);
  }

  const comment = Buffer.from(opts.comment ?? '', 'utf8');
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(opts.zip64 ? 0xffff : members.length, 8);
  eocd.writeUInt16LE(opts.zip64 ? 0xffff : members.length, 10);
  eocd.writeUInt32LE(opts.zip64 ? 0xffffffff : cdSize, 12);
  eocd.writeUInt32LE(opts.zip64 ? 0xffffffff : cdStart, 16);
  eocd.writeUInt16LE(comment.length, 20);
  push(Buffer.concat([eocd, comment]));

  return { data: Buffer.concat(parts), spans };
}

/** Deflated ZIP (level 9) from `[name, content]` pairs. */
export function zipFromPairs(members: Array<[string, string | Buffer]>): Buffer {
  return buildZip(
    members.map(([name, content]) => ({
      name,
      data: Buffer.isBuffer(content) ? content : Buffer.from(content),
      level: 9,
    })),
    { dosTime: 0 },
  ).data;
}

/** Deterministic XML-ish text, compressible like real document parts. */
export function xmlPart(seed: string, size: number): Buffer {
  let s = '<?xml version="1.0" encoding="UTF-8"?>\n<root>';
  for (let i = 0; s.length < size; i++) s += `<w:p id="${seed}-${i}"><w:t>${seed} line ${i}</w:t></w:p>\n`;
  return Buffer.from(s.slice(0, size), 'utf8');
}

/** Deterministic xorshift bytes that do not compress (fonts, images). */
export function noise(seed: number, size: number): Buffer {
  const b = Buffer.alloc(size);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < size; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    b[i] = x & 0xff;
  }
  return b;
}
