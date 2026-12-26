import { deflateRawSync } from 'zlib';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildZip, fixture } from 'neozip-test-kit';
import {
  MANIFEST_NAME,
  MATCH_MODE,
  MemberIndex,
  PRUNE_METHOD,
  StreamingZipWriter,
  createPrunedArchive,
  decodeNzp1Header,
  encodeNzp1Header,
  openPrunedArchive,
  scanZipLayoutFromFile,
  sha256Extra,
  verifyPrunedArchive,
  type RestorationTableEntry,
} from '../../src';
import { pruneMerkleRoot } from '../../src/blockchain';

const DOCX = readdirSync(fixture('office'))
  .filter((f) => f.endsWith('.docx'))
  .sort()
  .slice(0, 3)
  .map((f) => fixture(`office/${f}`));

interface CdRecord {
  name: string;
  nameOffset: number;
  needed: number;
  localNeeded: number;
  method: number;
  crcOffset: number;
}

/** Walk the central directory of a small archive. */
function centralRecords(bytes: Buffer): CdRecord[] {
  const eocd = bytes.length - 22;
  const out: CdRecord[] = [];
  let p = bytes.readUInt32LE(eocd + 16);
  for (let n = bytes.readUInt16LE(eocd + 10); n > 0; n--) {
    const nameLength = bytes.readUInt16LE(p + 28);
    const local = bytes.readUInt32LE(p + 42);
    out.push({
      name: bytes.toString('utf8', p + 46, p + 46 + nameLength),
      nameOffset: p + 46,
      needed: bytes.readUInt16LE(p + 6),
      localNeeded: bytes.readUInt16LE(local + 4),
      method: bytes.readUInt16LE(p + 10),
      crcOffset: p + 16,
    });
    p += 46 + nameLength + bytes.readUInt16LE(p + 30) + bytes.readUInt16LE(p + 32);
  }
  return out;
}

describe('AppNote 9.1.2 conformance', () => {
  let dir: string;
  let archive: string;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'nzp-appnote-'));
    archive = join(dir, 'a.nzip');
    const note = join(dir, 'note.txt');
    writeFileSync(note, 'plain note\n'.repeat(200));
    await createPrunedArchive(archive, [...DOCX, note], { unpack: false });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const edit = (change: (bytes: Buffer, records: CdRecord[]) => void): void => {
    const bytes = readFileSync(archive);
    change(bytes, centralRecords(bytes));
    writeFileSync(archive, bytes);
  };

  test('version needed is 6.3 for zstd, 2.0 for prune and 1.0 for stored entries', () => {
    const records = centralRecords(readFileSync(archive));
    expect(records.some((r) => r.method === 93)).toBe(true);
    expect(records.some((r) => r.method === PRUNE_METHOD)).toBe(true);
    for (const r of records) {
      expect(r.needed).toBe({ 0: 10, 93: 63 }[r.method] ?? 20);
      expect(r.localNeeded).toBe(r.needed);
    }
  });

  test('an entry whose ZIP CRC-32 differs from its NZP1 header fails', async () => {
    edit((bytes, records) => {
      const r = records.find((x) => x.method === PRUNE_METHOD)!;
      bytes.writeUInt32LE((bytes.readUInt32LE(r.crcOffset) ^ 1) >>> 0, r.crcOffset);
    });
    const res = await verifyPrunedArchive(archive);
    expect(res.ok).toBe(false);
    expect(res.entries.find((e) => !e.ok)!.error).toMatch(/CRC-32 differs/);
    await expect(pruneMerkleRoot(archive)).rejects.toThrow(/CRC-32 differs/);
  });

  test('prune entries without a manifest are malformed', async () => {
    edit((bytes, records) => {
      const r = records.find((x) => x.name === MANIFEST_NAME)!;
      bytes.write('META-INF/OTHER.NZIP', r.nameOffset, 'ascii');
    });
    expect(() => openPrunedArchive(archive)).toThrow(/PRUNE\.NZIP is missing/);
    await expect(verifyPrunedArchive(archive)).rejects.toThrow(/PRUNE\.NZIP is missing/);
  });

  test('prune parts that differ only by case are rejected', async () => {
    const zip = join(dir, 'dup.zip');
    writeFileSync(
      zip,
      buildZip([
        { name: 'META-INF/PRUNE/ITEMS/FONT-00000001.PRN', data: Buffer.from('a'), method: 0 },
        { name: 'META-INF/prune/items/font-00000001.prn', data: Buffer.from('b'), method: 0 },
      ]).data
    );
    await expect(verifyPrunedArchive(zip)).rejects.toThrow(/same META-INF entry/);
    await expect(pruneMerkleRoot(zip)).rejects.toThrow(/same META-INF entry/);
  });

  test('content names that differ only by case are separate files', async () => {
    const zip = join(dir, 'case.zip');
    writeFileSync(
      zip,
      buildZip([
        { name: 'a.txt', data: Buffer.from('lower'), method: 0 },
        { name: 'A.txt', data: Buffer.from('UPPER CASE'), method: 0 },
      ]).data
    );
    expect((await verifyPrunedArchive(zip)).ok).toBe(true);
    const index = new MemberIndex();
    for (const m of scanZipLayoutFromFile(zip).members) index.add({ ...m });
    expect(index.get('A.txt')!.compressedSize).toBe(10);
  });

  test('a plain entry is checked against 0x014E when the manifest has no digest', async () => {
    const zip = join(dir, 'sha.zip');
    const writer = new StreamingZipWriter(zip);
    writer.writeBufferEntry({
      name: 'a.txt',
      data: Buffer.from('hello'),
      method: 0,
      extra: sha256Extra(Buffer.alloc(32, 7)),
    });
    writer.finish();
    const res = await verifyPrunedArchive(zip);
    expect(res.ok).toBe(false);
    expect(res.entries[0].error).toMatch(/SHA-256/);
  });

  test('reserved recon flags 0 is rejected, and the manifest omits recon blobs', async () => {
    const raw = deflateRawSync(Buffer.from('x'.repeat(50)));
    const row: RestorationTableEntry = {
      name: 'x',
      type: 'content',
      crc32: 1,
      skeletonOffset: 0,
      compressedSize: raw.length,
      uncompressedSize: 50,
      method: 8,
      kind: 2,
      reconBlob: Buffer.from([0xaa, 0xbb, 0xcc]),
      pieces: [{ inline: Buffer.from('x') }],
    };
    const header = encodeNzp1Header({
      matchMode: MATCH_MODE.UNPACKED_SOLID,
      skeletonCodec: 'raw',
      skeletonChunked: false,
      rebuiltSize: raw.length,
      rebuiltCrc32: 1,
      rebuiltSha256: null,
      restorationTable: [row],
      skeletonSize: 0,
    });
    expect(decodeNzp1Header(header).restorationTable[0].reconBlob).toEqual(row.reconBlob);
    const flag = header.indexOf(row.reconBlob!) - 2;
    expect(header[flag]).toBe(1);
    header[flag] = 0;
    expect(() => decodeNzp1Header(header)).toThrow(/reserved/);

    const unpacked = join(dir, 'unpacked.nzip');
    await createPrunedArchive(unpacked, DOCX);
    const opened = openPrunedArchive(unpacked);
    try {
      const rows = opened.manifest!.entries.flatMap((e) => e.restoredParts ?? []);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r).not.toHaveProperty('reconBlob');
        if (r.kind === 2) expect(r.reconBytes).toBeGreaterThan(0);
      }
    } finally {
      opened.close();
    }
    expect((await verifyPrunedArchive(unpacked)).ok).toBe(true);
  });
});
