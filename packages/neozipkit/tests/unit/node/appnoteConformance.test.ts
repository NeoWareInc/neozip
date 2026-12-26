/**
 * NeoZipKit against NEOZIP_APPNOTE.md: one block per rule that the 1.0.0 readiness
 * review found the kit breaking. Headers are read from the raw bytes, not through ZipEntry.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync, zstdCompressSync } from 'node:zlib';
import ZipkitNode from '../../../src/node/ZipkitNode';
import Zipkit from '../../../src/core/Zipkit';
import ZipEntry from '../../../src/core/ZipEntry';
import { ZipCopy } from '../../../src/core/ZipCopy';
import { ZipCopyNode } from '../../../src/node/ZipCopyNode';
import { ZipReaderNode } from '../../../src/node/ZipReaderNode';
import { ZipReaderBrowser } from '../../../src/browser/ZipReaderBrowser';
import { buildZipBufferSync } from '../../../src/node/buildZipBuffer';
import { updateManifest } from '../../../src/node/manifest';
import { makeOriginExtra, parseOriginFromExtra } from '../../../src/core/origin/OriginExtra';
import { createManifest } from '../../../src/core/manifest';
import { computeArchiveMerkleRoot } from '../../../src/core/merkle/MerkleRoot';
import { crc32, sha256 } from '../../../src/core/encryption/ZipCrypto';
import { getExtraField } from '../../../src/core/extra';
import { decodeZipText } from '../../../src/core/zipText';
import { HDR_ID } from '../../../src/core/constants/Headers';
import { NEOZIPKIT_INFO } from '../../../src/types';
import { VERSION } from '../../../src/core/version';
import type { CompressOptions } from '../../../src/core/ZipCompress';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nz-appnote-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const at = (...p: string[]): string => path.join(dir, ...p);
const put = (name: string, data: Buffer | string): string => {
  fs.writeFileSync(at(name), data);
  return at(name);
};

type RawHeader = {
  version: number;
  flags: number;
  method: number;
  time: number;
  crc: number;
  csize: number;
  usize: number;
  name: Buffer;
  extra: Buffer;
};

/** Local and central headers of every entry, straight from the bytes. */
function headers(zip: Buffer): Array<{ local: RawHeader; central: RawHeader; offset: number }> {
  const eocd = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
  let pos = zip.readUInt32LE(eocd + 16);
  const read = (p: number, name: number): RawHeader => ({
    version: zip.readUInt16LE(p),
    flags: zip.readUInt16LE(p + 2),
    method: zip.readUInt16LE(p + 4),
    time: zip.readUInt32LE(p + 6),
    crc: zip.readUInt32LE(p + 10),
    csize: zip.readUInt32LE(p + 14),
    usize: zip.readUInt32LE(p + 18),
    name: zip.subarray(name, name + zip.readUInt16LE(p + 22)),
    extra: zip.subarray(
      name + zip.readUInt16LE(p + 22),
      name + zip.readUInt16LE(p + 22) + zip.readUInt16LE(p + 24)
    ),
  });
  const out = [];
  for (let n = zip.readUInt16LE(eocd + 10); n > 0; n--) {
    const offset = zip.readUInt32LE(pos + 42);
    const central = read(pos + 6, pos + 46);
    out.push({ local: read(offset + 4, offset + 30), central, offset });
    pos += 46 + central.name.length + central.extra.length + zip.readUInt16LE(pos + 32);
  }
  return out;
}

/** Write `files` the way neozip-cli does: writeZipEntry, central directory, EOCD. */
async function writeArchive(
  files: Array<{ name: string; data: Buffer | string; setup?: (e: ZipEntry) => void }>,
  options?: CompressOptions
): Promise<string> {
  const kit = new ZipkitNode();
  const writer = await kit.initializeZipFile(at('out.zip'));
  const entries: ZipEntry[] = [];
  for (const [i, f] of files.entries()) {
    const src = put(`src-${i}`, f.data);
    const entry = kit.createZipEntry(f.name);
    f.setup?.(entry);
    await kit.writeZipEntry(writer, entry, src, options);
    entries.push(entry);
  }
  const size = await kit.writeCentralDirectory(writer, entries);
  await kit.writeEndOfCentralDirectory(writer, entries.length, size, writer.currentPosition - size);
  await kit.finalizeZipFile(writer);
  return at('out.zip');
}

async function open(file: string, password?: string): Promise<ZipkitNode> {
  const kit = new ZipkitNode();
  await kit.loadZipFile(file);
  if (password) (kit as unknown as { password: string }).password = password;
  return kit;
}

describe('§9.1 local and central headers agree with the payload', () => {
  const small = 'tiny';
  const text = 'the quick brown fox '.repeat(50);
  const large = Buffer.alloc(1_300_000, 'neozip streaming payload ');
  const cases: Array<[string, CompressOptions | undefined, string | Buffer, number, number]> = [
    ['default is Deflate', undefined, text, 8, 20],
    ['useZstd', { useZstd: true }, text, 93, 63],
    ['useZstd below 100 bytes is stored', { useZstd: true }, small, 0, 10],
    ['level 0', { level: 0 }, text, 0, 10],
    ['large, default', undefined, large, 8, 20],
    ['large, useZstd', { useZstd: true }, large, 93, 63],
    ['large, level 0', { level: 0 }, large, 0, 10],
    ['ZipCrypto over Store needs 2.0', { level: 0, password: 'pw', encryptionMethod: 'zipcrypto' }, text, 0, 20],
    ['NeoEncrypt keeps the method version', { password: 'pw' }, text, 8, 20],
    ['NeoEncrypt, large, level 0', { level: 0, password: 'pw' }, large, 0, 10],
    ['WinZip AES over Deflate', { password: 'pw', encryptionMethod: 'aes256' }, text, 99, 51],
    ['WinZip AES over Zstandard, large', { password: 'pw', encryptionMethod: 'aes256', useZstd: true }, large, 99, 63],
  ];
  test.each(cases)('%s', async (_name, options, data, method, version) => {
    const file = await writeArchive([{ name: 'a.txt', data }], options);
    const [{ local, central }] = headers(fs.readFileSync(file));
    expect(central.method).toBe(method);
    expect(central.version).toBe(version);
    for (const key of ['version', 'flags', 'method', 'time', 'crc', 'csize', 'usize'] as const) {
      expect([key, local[key]]).toEqual([key, central[key]]);
    }
    expect(getExtraField(local.extra, HDR_ID.AES)).toEqual(getExtraField(central.extra, HDR_ID.AES));
    const kit = await open(file, options?.password ?? undefined);
    const got = await kit.extractToBuffer(kit.getDirectory()[0]);
    expect(got.equals(Buffer.from(data))).toBe(true);
  });

  test('an entry that is copied, not updated, keeps its version needed', () => {
    const src = new ZipEntry('a.txt');
    src.cmpMethod = 8;
    const read = new ZipEntry(null);
    read.readZipEntry(src.centralDirEntry());
    read.isUpdated = false;
    const raw = read.centralDirEntry();
    expect(raw.readUInt16LE(6)).toBe(20);
    expect(raw.readUInt16LE(4)).toBe(src.centralDirEntry().readUInt16LE(4));
  });
});

describe('§9.5 names', () => {
  test('ZipEntry writes UTF-8 with bit 11, and never a substituted name under bit 11', () => {
    const entry = new ZipEntry('naïve/日本.txt');
    for (const [raw, flags, len, start] of [
      [entry.createLocalHdr(), 6, 26, 30],
      [entry.centralDirEntry(), 8, 28, 46],
    ] as const) {
      expect(raw.readUInt16LE(flags) & 0x800).toBe(0x800);
      expect(raw.subarray(start, start + raw.readUInt16LE(len)).toString('utf8')).toBe('naïve/日本.txt');
    }
    const unicodePath = new ZipEntry('naïve.txt');
    unicodePath.emitUnicodePath = true;
    const raw = unicodePath.createLocalHdr();
    expect(raw.readUInt16LE(6) & 0x800).toBe(0);
    expect(raw.subarray(30, 39).toString()).toBe('na?ve.txt');
    expect(raw.readUInt16LE(39)).toBe(HDR_ID.UNICODE_PATH);
    expect(raw.readUInt32LE(44)).toBe(crc32(Buffer.from('na?ve.txt')) >>> 0);
  });

  test('quotes in an ASCII name add nothing; a non-ASCII comment sets bit 11', () => {
    const quoted = new ZipEntry(`it's "x".txt`);
    expect(quoted.createLocalHdr().readUInt16LE(28)).toBe(0);
    expect(quoted.bitFlags).toBe(0);
    const commented = new ZipEntry('a.txt', 'é');
    expect(commented.centralDirEntry().readUInt16LE(8) & 0x800).toBe(0x800);
  });

  test('encrypted entries keep bit 11 in the local header', async () => {
    const file = await writeArchive([{ name: 'é.txt', data: 'x' }], { password: 'pw' });
    const [{ local, central }] = headers(fs.readFileSync(file));
    expect(local.flags).toBe(0x801);
    expect(central.flags).toBe(0x801);
  });

  test('a copied archive keeps the name bytes and flags of its local headers', async () => {
    const zip = buildZipBufferSync([
      { name: 'é.txt', data: Buffer.from('1'), method: 0 },
      { name: 'ü.txt', data: Buffer.from('2'), method: 0, emitUnicodePath: true },
      { name: 'xx.txt', data: Buffer.from('3'), method: 0 },
    ]);
    // Third name: CP437 bytes without any encoding mark
    for (let i = zip.indexOf('xx.txt'); i >= 0; i = zip.indexOf('xx.txt', i + 1)) zip[i] = 0x82;
    const { zipBuffer } = await new ZipCopy(new Zipkit()).copyZipBuffer(zip);
    const copied = headers(zipBuffer);
    expect(copied.length).toBe(3);
    for (const { local, central } of copied) {
      expect(central.name.equals(local.name)).toBe(true);
      expect(central.flags).toBe(local.flags);
    }
    expect(ZipReaderNode.fromBuffer(zipBuffer).entries().slice(0, 2).map((e) => e.name)).toEqual(['é.txt', 'ü.txt']);
  });

  test('names without bit 11 are read as UTF-8 when well-formed, otherwise as CP437', async () => {
    const zip = buildZipBufferSync([
      { name: 'xx.txt', data: Buffer.from('1'), method: 0 },
      { name: 'yy.txt', data: Buffer.from('2'), method: 0 },
    ]);
    for (const [from, to] of [['xx.txt', '82e1'], ['yy.txt', 'c3a9']]) {
      for (let i = zip.indexOf(from); i >= 0; i = zip.indexOf(from, i + 1)) zip.write(to, i, 'hex');
    }
    const want = ['éß.txt', 'é.txt'];
    expect(ZipReaderNode.fromBuffer(zip).entries().map((e) => e.name)).toEqual(want);
    const browser = await ZipReaderBrowser.fromArrayBuffer(new Uint8Array(zip).buffer);
    expect(browser.entries().map((e) => e.name)).toEqual(want);
    const kit = new Zipkit();
    kit.loadZip(zip);
    expect(kit.getDirectory().map((e) => e.filename)).toEqual(want);
    for (let i = 0x80; i < 0x100; i++) expect(decodeZipText(Uint8Array.of(i), false)).toHaveLength(1);
  });

  test.each(['../evil.txt', '/abs.txt', 'a\\..\\..\\evil.txt', 'C:\\evil.txt'])(
    'extraction refuses %s',
    async (name) => {
      put('bad.zip', buildZipBufferSync([{ name, data: Buffer.from('x'), method: 0 }]));
      const kit = new ZipkitNode();
      await expect(kit.extractZipFile(at('bad.zip'), at('out', 'dir'))).rejects.toThrow(/Unsafe path/);
      expect(fs.existsSync(at('evil.txt'))).toBe(false);
      await kit.closeFile();
    }
  );
});

describe('§1.1 / §1.3 META-INF', () => {
  const duplicated = (): Buffer =>
    buildZipBufferSync([
      { name: 'META-INF/manifest.json', data: Buffer.from('{}'), method: 0 },
      { name: 'meta-inf/MANIFEST.json', data: Buffer.from('{}'), method: 0 },
    ]);

  test('an exact match does not hide a second case variant', async () => {
    const zip = duplicated();
    const opts = { caseInsensitiveMeta: true };
    expect(() => ZipReaderNode.fromBuffer(zip).getEntry('META-INF/manifest.json', opts)).toThrow(/malformed/);
    const browser = await ZipReaderBrowser.fromArrayBuffer(new Uint8Array(zip).buffer);
    expect(() => browser.getEntry('META-INF/manifest.json', opts)).toThrow(/malformed/);
    await expect(browser.readManifest()).rejects.toThrow(/malformed/);
    const kit = new ZipkitNode();
    kit.loadZip(zip);
    expect(() => kit.getZipEntry('META-INF/manifest.json')).toThrow(/malformed/);
  });

  test.each(['zipcrypto', 'aes256', 'neo-aes256'] as const)(
    'META-INF is not encrypted with %s; content is, including empty files',
    async (encryptionMethod) => {
      const files = [
        { name: 'META-INF/TOKEN.NZIP', data: '{"a":1}' },
        { name: 'empty.txt', data: '' },
        { name: 'a.txt', data: 'secret' },
      ];
      for (const options of [{ useZstd: true }, { level: 0 }, {}]) {
        const file = await writeArchive(files, { ...options, password: 'pw', encryptionMethod });
        const [meta, empty, content] = headers(fs.readFileSync(file));
        expect(meta.central.flags & 1).toBe(0);
        expect(meta.local.flags & 1).toBe(0);
        expect(empty.central.flags & 1).toBe(1);
        expect(empty.central.csize).toBeGreaterThanOrEqual(12);
        expect(content.central.flags & 1).toBe(1);
        const kit = await open(file, 'pw');
        for (const [i, e] of kit.getDirectory().entries()) {
          expect((await kit.extractToBuffer(e)).toString()).toBe(files[i].data);
          await kit.testEntry(e);
        }
        await kit.closeFile();
        const buffered = new Zipkit();
        buffered.loadZip(fs.readFileSync(file));
        const wrong = await open(file, 'not it');
        await expect(wrong.testEntry(wrong.getDirectory()[2])).rejects.toThrow();
        await wrong.closeFile();
      }
    }
  );

  test('the core compressor does not encrypt META-INF either', async () => {
    const kit = new Zipkit();
    const entry = kit.createZipEntry('META-INF/x.json');
    const out = await kit.compressData(entry, Buffer.from('{}'), { password: 'pw', level: 0 });
    expect(out.toString()).toBe('{}');
    expect(entry.isEncrypted).toBe(false);
  });

  test('extractZipFile leaves META-INF out in any casing', async () => {
    put('m.zip', buildZipBufferSync([
      { name: 'meta-inf/x.json', data: Buffer.from('{}'), method: 0 },
      { name: 'a.txt', data: Buffer.from('a'), method: 0 },
    ]));
    const kit = new ZipkitNode();
    await kit.extractZipFile(at('m.zip'), at('out'));
    await kit.closeFile();
    expect(fs.readdirSync(at('out'))).toEqual(['a.txt']);
  });
});

describe('§9.2 readers say why an entry cannot be decrypted', () => {
  async function encrypted(options: CompressOptions): Promise<ZipkitNode> {
    return open(await writeArchive([{ name: 'a.txt', data: 'secret' }], options));
  }

  test.each([1, 2])('WinZip AES strength %i is unsupported, not a wrong password', async (strength) => {
    const kit = await encrypted({ password: 'pw', encryptionMethod: 'aes256' });
    (kit as unknown as { password: string }).password = 'pw';
    const entry = kit.getDirectory()[0];
    entry.aesStrength = strength;
    await expect(kit.testEntry(entry)).rejects.toThrow(/Unsupported AES strength/);
    await expect(kit.extractToFile(entry, at('x'))).rejects.toThrow(/Unsupported AES strength/);
    expect(fs.existsSync(at('x'))).toBe(false);
    await kit.closeFile();
  });

  test('ciphertext is never returned when there is no password', async () => {
    const kit = await encrypted({ password: 'pw', level: 0 });
    const entry = kit.getDirectory()[0];
    await expect(kit.extractToBuffer(entry, { skipHashCheck: true })).rejects.toThrow(/needs a password/);
    await kit.closeFile();
    const buffered = new Zipkit();
    buffered.loadZip(fs.readFileSync(at('out.zip')));
    await expect(buffered.extract(buffered.getDirectory()[0], true)).rejects.toThrow(/needs a password/);
  });

  test('AE-2 still checks a declared SHA-256', async () => {
    const kit = await encrypted({ password: 'pw', encryptionMethod: 'aes256', useSHA256: true });
    (kit as unknown as { password: string }).password = 'pw';
    const entry = kit.getDirectory()[0];
    entry.aesVersion = 2;
    entry.crc = 0;
    await kit.testEntry(entry);
    entry.sha256 = '00'.repeat(32);
    await expect(kit.testEntry(entry)).rejects.toThrow();
    await kit.closeFile();
  });
});

describe('§7.1 Extra Field 0x014E', () => {
  const digest = sha256(Buffer.from('x'));
  const parse = (payload: Buffer): string | null => {
    const extra = Buffer.alloc(4 + payload.length);
    extra.writeUInt16LE(HDR_ID.SHA256, 0);
    extra.writeUInt16LE(payload.length, 2);
    payload.copy(extra, 4);
    const src = new ZipEntry('a');
    src.additionalExtra = extra;
    const entry = new ZipEntry(null);
    entry.readZipEntry(src.centralDirEntry());
    return entry.sha256;
  };
  test('accepts 32 bytes and legacy ASCII hex, ignores anything else', () => {
    expect(parse(Buffer.from(digest, 'hex'))).toBe(digest);
    expect(parse(Buffer.from(digest.toUpperCase()))).toBe(digest);
    expect(parse(Buffer.alloc(20, 1))).toBeNull();
    expect(parse(Buffer.alloc(64, 0x7a))).toBeNull();
    expect(parse(Buffer.alloc(0))).toBeNull();
  });
  test('writers refuse a digest that is not 32 bytes', () => {
    const entry = new ZipEntry('a');
    entry.sha256 = 'abcd';
    expect(() => entry.createLocalHdr()).toThrow(/expected 32 bytes/);
  });
});

describe('§7.3 / §7.4 Merkle roots', () => {
  const members = [
    { name: 'a.txt', data: Buffer.from('alpha'), method: 0 as const, useSHA256: true },
    { name: 'b.txt', data: Buffer.alloc(0), method: 0 as const },
    { name: 'c.txt', data: Buffer.from('charlie'), method: 8 as const },
  ];
  const content = members.map((m) => ({ path: m.name, content: m.data }));
  test('v0 covers entries without a digest; the sync form returns null instead of a subset', async () => {
    const full = computeArchiveMerkleRoot(content, 'v0');
    const subset = computeArchiveMerkleRoot(content.slice(0, 1), 'v0');
    const zip = buildZipBufferSync(members);
    const file = await open(put('m.zip', zip));
    const buffered = new Zipkit();
    buffered.loadZip(zip);
    for (const kit of [file, buffered]) {
      expect(await kit.getMerkleRootAsync({ algorithm: 'v0' })).toBe(full);
      expect(await kit.getMerkleRootAsync({ algorithm: 'v0', declaredDigestsOnly: true })).toBe(subset);
      expect(kit.getMerkleRoot({ algorithm: 'v0' })).toBeNull();
      expect(kit.getMerkleRoot({ algorithm: 'v0', declaredDigestsOnly: true })).toBe(subset);
      expect(kit.getDirectory()[1].sha256).toBeNull();
    }
    await file.closeFile();
  });
  test('v1 has no root when an entry has no leaf or two paths normalize to the same name', () => {
    expect(computeArchiveMerkleRoot([...content, { path: 'd', contentSha256: '00'.repeat(32) }], 'v1')).toBeNull();
    expect(computeArchiveMerkleRoot([...content, { path: './a.txt', content: Buffer.from('x') }], 'v1')).toBeNull();
  });
});

describe('§9.6 / §9.7 platform fields and timestamps', () => {
  test('0x5455 carries the modification time and wins over the DOS fields', () => {
    const entry = new ZipEntry('a');
    entry.timeDateDOS = entry.setDateTime(new Date(2001, 1, 3, 4, 5, 6));
    for (const seconds of [1_600_000_000, 0, -86_400]) {
      entry.universalTime = seconds;
      const back = new ZipEntry(null);
      back.readZipEntry(entry.centralDirEntry());
      expect(back.universalTime).toBe(seconds);
      expect(back.getModifiedTime()!.getTime()).toBe(seconds * 1000);
      expect(new ZipkitNode().extractEntryTimestamps(back).mtime!.getTime()).toBe(seconds * 1000);
    }
    entry.universalTime = null;
    expect(entry.getModifiedTime()).toEqual(new Date(2001, 1, 3, 4, 5, 6));
  });

  test('times before 1980 become 1980-01-01 00:00:00', () => {
    const entry = new ZipEntry('a');
    expect(entry.parseDateTime(entry.setDateTime(new Date(1975, 5, 5, 12)))).toEqual(new Date(1980, 0, 1));
    const zip = buildZipBufferSync([{ name: 'a', data: Buffer.from('a'), mtime: new Date(1970, 5, 5) }]);
    expect(headers(zip)[0].central.time).toBe(0x00210000);
  });

  const withExtra = (id: number, data: Buffer): ZipEntry => {
    const src = new ZipEntry('a');
    const rec = Buffer.alloc(4);
    rec.writeUInt16LE(id, 0);
    rec.writeUInt16LE(data.length, 2);
    src.additionalExtra = Buffer.concat([rec, data]);
    const entry = new ZipEntry(null);
    entry.readZipEntry(src.centralDirEntry());
    return entry;
  };

  test('0x7855 is a symlink only when version, length and size agree', () => {
    const link = Buffer.from([1, 2, 0, 0x61, 0x62]);
    expect(withExtra(HDR_ID.SYMLINK, link).linkTarget).toBe('ab');
    for (const bad of [
      Buffer.from([1, 1, 0, 0x61, 0x62]), // trailing byte
      Buffer.from([2, 2, 0, 0x61, 0x62]), // version
      Buffer.from([1, 0, 0]), // empty target
      Buffer.from([0xe8, 0x03, 0xe8, 0x03]), // Info-ZIP Ux: uid 1000, gid 1000
      Buffer.alloc(0),
    ]) {
      expect(withExtra(HDR_ID.SYMLINK, bad).isSymlink).toBe(false);
    }
  });

  test('0x7875 is written for root (uid and gid 0)', () => {
    const entry = new ZipEntry('a');
    entry.uid = 0;
    entry.gid = 0;
    const back = new ZipEntry(null);
    back.readZipEntry(entry.centralDirEntry());
    expect([back.uid, back.gid]).toEqual([0, 0]);
  });

  test('0x7865 accepts short names', () => {
    const entry = withExtra(HDR_ID.HARDLINK, Buffer.from([1, 7, 0, 0, 0, 1, 0, 0x62]));
    expect(entry.isHardLink).toBe(true);
    expect(entry.originalEntry).toBe('b');
    expect(entry.inode).toBe(7);
  });

  test.skipIf(process.platform === 'win32')('symlinks store the target as data with S_IFLNK', async () => {
    const file = await writeArchive([
      {
        name: 'link',
        data: 'content of the linked file',
        setup: (e) => {
          e.isSymlink = true;
          e.linkTarget = 'some/target.txt';
        },
      },
    ]);
    const kit = await open(file);
    const entry = kit.getDirectory()[0];
    expect((entry.extFileAttr >>> 16) & 0o170000).toBe(0o120000);
    expect((await kit.extractToBuffer(entry)).toString()).toBe('some/target.txt');
    const result = await kit.extractEntryToPath(entry, at('restored'), { symlinks: true });
    expect(result.success).toBe(true);
    expect(fs.readlinkSync(at('restored'))).toBe('some/target.txt');
    await kit.closeFile();
  });
});

describe('§9.8 data descriptors', () => {
  /** One Deflate entry with bit 3 and a descriptor of the given form, then a stored one. */
  function streamed(signature: boolean, zip64: boolean): Buffer {
    const data = Buffer.from('descriptor '.repeat(20));
    const payload = deflateRawSync(data);
    const u32 = (v: number): Buffer => {
      const b = Buffer.alloc(4);
      b.writeUInt32LE(v >>> 0);
      return b;
    };
    const size = (v: number): Buffer => (zip64 ? Buffer.concat([u32(v), u32(0)]) : u32(v));
    const descriptor = Buffer.concat([
      signature ? u32(0x08074b50) : Buffer.alloc(0),
      u32(crc32(data)),
      size(payload.length),
      size(data.length),
    ]);
    const plain = buildZipBufferSync([
      { name: 'a', data, method: 8, precompressed: { method: 8, data: payload, crc32: crc32(data), uncompressedSize: data.length } },
      { name: 'b', data: Buffer.from('second'), method: 0 },
    ]);
    const [a, b] = headers(plain);
    const cut = b.offset;
    const eocd = plain.lastIndexOf(Buffer.from('504b0506', 'hex'));
    const cd = plain.readUInt32LE(eocd + 16);
    const local = Buffer.from(plain.subarray(a.offset, cut));
    local.writeUInt16LE(8, 6);
    local.fill(0, 14, 26);
    const tail = Buffer.from(plain.subarray(cut));
    tail.writeUInt16LE(8, cd - cut + 8);
    const second = cd - cut + 46 + 1;
    tail.writeUInt32LE(cut + descriptor.length, second + 42);
    tail.writeUInt32LE(cd + descriptor.length, eocd - cut + 16);
    return Buffer.concat([local, descriptor, tail]);
  }

  test.each([
    [true, false],
    [false, false],
    [true, true],
    [false, true],
  ])('entries are copied with their descriptor (signature %s, 8-byte sizes %s)', async (signature, zip64) => {
    const zip = streamed(signature, zip64);
    put('in.zip', zip);
    const { zipBuffer } = await new ZipCopy(new Zipkit()).copyZipBuffer(zip);
    await new ZipCopyNode().copyZipFile(at('in.zip'), at('copy.zip'));
    const kit = await open(at('in.zip'));
    const first = headers(zip)[1].offset;
    expect((await kit.copyEntry(kit.getDirectory()[0])).equals(zip.subarray(0, first))).toBe(true);
    await kit.closeFile();
    for (const out of [zipBuffer, fs.readFileSync(at('copy.zip'))]) {
      expect(out.subarray(0, first).equals(zip.subarray(0, first))).toBe(true);
      const r = ZipReaderNode.fromBuffer(out);
      expect(r.readEntry('a').toString()).toBe('descriptor '.repeat(20));
      expect(r.readEntry('b').toString()).toBe('second');
    }
  });
});

describe('§9.9 legacy Zstandard padding', () => {
  const data = Buffer.from('legacy frame '.repeat(30));
  const legacy = (padding: Buffer): Buffer =>
    buildZipBufferSync([
      {
        name: 'a',
        precompressed: {
          method: 93,
          data: zstdCompressSync(Buffer.concat([data, padding])),
          crc32: crc32(data),
          uncompressedSize: data.length,
        },
      },
    ]);
  const collect = async (r: ZipReaderNode): Promise<Buffer> => {
    const chunks: Buffer[] = [];
    for await (const c of r.openReadStream('a')) chunks.push(c as Buffer);
    return Buffer.concat(chunks);
  };

  test('light readers repair exactly 18 zero bytes', async () => {
    const zip = legacy(Buffer.alloc(18));
    const r = ZipReaderNode.fromBuffer(zip);
    expect(r.readEntry('a').equals(data)).toBe(true);
    expect((await collect(r)).equals(data)).toBe(true);
    const browser = await ZipReaderBrowser.fromArrayBuffer(new Uint8Array(zip).buffer);
    expect(Buffer.from(await browser.readEntry('a')).equals(data)).toBe(true);
  });

  test.each([Buffer.alloc(17), Buffer.alloc(19), Buffer.alloc(18, 1)])('anything else is a size error', async (padding) => {
    const r = ZipReaderNode.fromBuffer(legacy(padding));
    expect(() => r.readEntry('a')).toThrow(/expected/);
    await expect(collect(r)).rejects.toThrow(/expected/);
  });
});

describe('§2.2 / §4.1 manifest', () => {
  test('updateManifest puts the manifest first, whether it adds or replaces it', async () => {
    const file = put('m.zip', buildZipBufferSync([
      { name: 'a.txt', data: Buffer.from('a'), method: 0 },
      { name: 'b.txt', data: Buffer.from('b'), method: 0 },
    ]));
    const names = (): string[] => {
      const r = ZipReaderNode.open(file);
      const out = r.entries().map((e) => e.name);
      r.close();
      return out;
    };
    await updateManifest(file, (m) => m);
    expect(names()).toEqual(['META-INF/manifest.json', 'a.txt', 'b.txt']);
    const m = await updateManifest(file, (x) => ({ ...x, createdAt: '2026-12-26T12:00:00-05:00' }));
    expect(m.createdAt).toBe('2026-12-26T17:00:00.000Z');
    expect(names()[0]).toBe('META-INF/manifest.json');
  });
  test('createdAt is written as RFC 3339 UTC', () => {
    const make = (createdAt: string): string => createManifest({ specVersion: '0.3.0', createdAt }).createdAt;
    expect(make('2026-12-26T12:00:00Z')).toBe('2026-12-26T12:00:00Z');
    expect(make('Sat, 26 Dec 2026 12:00:00 GMT')).toBe('2026-12-26T12:00:00.000Z');
  });
});

describe('§7.1.1 origin locator', () => {
  test('writes one digest: SHA-256 when given, otherwise CRC-32', () => {
    const both = parseOriginFromExtra(makeOriginExtra({ crc32: 1, sha256: '11'.repeat(32) }));
    expect(both?.crc32).toBeUndefined();
    expect(both?.sha256).toBeDefined();
    expect(parseOriginFromExtra(makeOriginExtra({ crc32: 1 }))?.crc32).toBe(1);
  });
  test('accepts only absolute http, https and file URIs', () => {
    for (const uri of ['https://example.org/a?b#c', 'http://h/', 'file:///home/x', 'https://example.org/é']) {
      expect(parseOriginFromExtra(makeOriginExtra({ uri }))?.uri).toBe(uri);
    }
    for (const uri of ['docs/a.pdf', '/home/x', 'C:\\x.pdf', 'ftp://h/x', 'https:', 'https:///x', 'https://h/a b', 'https://h/a\0']) {
      expect(() => makeOriginExtra({ uri })).toThrow(/absolute/);
    }
  });
});

test('loadZipFile reads a central directory larger than the buffer', async () => {
  const members = Array.from({ length: 6000 }, (_, i) => ({
    name: `${i}-${'n'.repeat(60)}`,
    data: Buffer.from('x'),
    method: 0 as const,
  }));
  const kit = await open(put('many.zip', buildZipBufferSync(members)));
  expect(kit.getDirectory().map((e) => e.filename)).toEqual(members.map((m) => m.name));
  await kit.closeFile();
});

test('the exported version constants agree', () => {
  expect(NEOZIPKIT_INFO.version).toBe(VERSION.number);
});
