import { createHash, randomBytes } from 'crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { writeZipFileSync } from 'neozipkit/node';
import {
  MANIFEST_NAME,
  MATCH_MODE,
  PRUNE_ITEM_METHOD,
  PRUNE_METHOD,
  analyzeFiles,
  archiveInfo,
  createPrunedArchive,
  decodeNzp1Header,
  extractPrunedArchive,
  openPrunedArchive,
  readPruneMethodExtra,
  verifyPrunedArchive,
} from '../../src';
import { readSha256Extra } from '../../src/archive/manifest';
import { encodeZlibStream } from '../../src/pdf/flate';
import { buildPdf, buildZip, fixture, fontProgram, xmlPart } from 'neozip-test-kit';

const list = (sub: string, ext: string) =>
  readdirSync(fixture(sub))
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => fixture(`${sub}/${f}`));
const DOCX = list('office', '.docx');
const PDF = list('pdf', '.pdf');

function expectSameFiles(outDir: string, originals: string[]): void {
  for (const p of originals) {
    expect(readFileSync(join(outDir, basename(p))).equals(readFileSync(p))).toBe(true);
  }
}

describe('part pruning (MATCH_MODE.PART_CRC32 / NZP1)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-office-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('docx fixtures prune shared parts and rebuild byte-for-byte', async () => {
    const archivePath = join(dir, 'laws.nzip');
    const res = await createPrunedArchive(archivePath, DOCX, { unpack: false });

    expect(res.manifest.matchMode).toBe(MATCH_MODE.PART_CRC32);
    expect(res.manifest.prunedItems.length).toBeGreaterThan(10);
    expect(res.manifest.entries.every((e) => e.mode === 'parts')).toBe(true);
    for (const e of res.manifest.entries) {
      expect(e.restoredParts!.length).toBeGreaterThan(10);
    }
    const [first, ...rest] = res.manifest.entries;
    expect(first.stats!.container).toBe('zip');
    expect(first.stats!.duplicateParts).toBe(0);
    for (const e of rest) {
      expect(e.stats!.duplicateParts).toBeGreaterThan(10);
      expect(e.stats!.keptDuplicates).toBe(0);
    }
    expect(res.archiveSize).toBeLessThan(res.inputBytes * 0.75);

    const opened = openPrunedArchive(archivePath);
    try {
      const docEntry = opened.reader.entries().find((e) => e.method === PRUNE_METHOD)!;
      const header = decodeNzp1Header(opened.reader.readRaw(docEntry).compressed);
      expect(header.matchMode).toBe(MATCH_MODE.PART_CRC32);
      expect(header.skeletonCodec).toBe('zstd');
      expect(readPruneMethodExtra(docEntry.centralExtra)).toBe(93);
      expect(header.restorationTable.length).toBeGreaterThan(10);
      const part = opened.reader.entries().find((e) => e.method === PRUNE_ITEM_METHOD)!;
      expect(readPruneMethodExtra(part.centralExtra)).toBe(0);
      expect(opened.reader.getEntry(MANIFEST_NAME)!.method).toBe(93);
    } finally {
      opened.close();
    }

    expect((await verifyPrunedArchive(archivePath)).ok).toBe(true);
    expect(archiveInfo(archivePath).prunedItems).toBe(res.manifest.prunedItems.length);
    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expectSameFiles(outDir, DOCX);
  });

  test('large shared parts have no size limit and large skeletons stream raw', async () => {
    const font = Buffer.alloc(10 * 1024 * 1024);
    for (let i = 0; i < font.length; i += 4) font.writeUInt32LE((i * 2654435761) >>> 0, i);
    const image = Buffer.alloc(6 * 1024 * 1024, 0x5a);
    const docA = join(dir, 'Large_A.docx');
    const docB = join(dir, 'Large_B.docx');
    const members = (body: string, extra: { name: string; data: Buffer; method: 0 }[] = []) => [
      { name: '[Content_Types].xml', data: Buffer.from('<Types/>'), method: 8 as const },
      { name: 'word/fonts/font1.odttf', data: font, method: 0 as const },
      { name: 'word/media/image1.png', data: image, method: 8 as const },
      { name: 'word/document.xml', data: Buffer.from(body), method: 8 as const },
      ...extra,
    ];
    writeZipFileSync(
      docA,
      members('<w:document>A</w:document>', [
        { name: 'word/embeddings/unique.bin', data: randomBytes(5 * 1024 * 1024), method: 0 },
      ])
    );
    writeZipFileSync(docB, members('<w:document>B</w:document>'));

    const archivePath = join(dir, 'large.nzip');
    const res = await createPrunedArchive(archivePath, [docA, docB]);
    const total = statSync(docA).size + statSync(docB).size;
    expect(res.inputBytes).toBe(total);
    expect(res.archiveSize).toBeLessThan(total * 0.75);
    const fontItem = res.manifest.prunedItems.find((it) => it.type === 'font')!;
    expect(fontItem.uncompressedSize).toBe(font.length);
    expect(fontItem.refCount).toBe(2);

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expectSameFiles(outDir, [docA, docB]);
  });

  test('a CRC-32 collision keeps both parts instead of merging them', async () => {
    const shared = xmlPart('styles', 20_000);
    const docA = join(dir, 'A.docx');
    const docB = join(dir, 'B.docx');
    const doc = (image: Buffer, body: string) =>
      buildZip([
        { name: 'word/styles.xml', data: shared },
        { name: 'word/media/image1.png', data: image, method: 0, crc32: 0x12345678 },
        { name: 'word/document.xml', data: xmlPart(body, 5000) },
      ]).data;
    writeFileSync(docA, doc(Buffer.alloc(4000, 1), 'a'));
    writeFileSync(docB, doc(Buffer.alloc(4000, 2), 'b'));

    const archivePath = join(dir, 'collide.nzip');
    const res = await createPrunedArchive(archivePath, [docA, docB]);
    const b = res.manifest.entries[1];
    expect(b.stats!.duplicateParts).toBe(1);
    expect(b.stats!.keptDuplicates).toBe(1);
    const restored = b.restoredParts!.map((r) => r.name);
    expect(restored).toContain('word/styles.xml');
    expect(restored).not.toContain('word/media/image1.png');

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expectSameFiles(outDir, [docA, docB]);
  });

  test('PDF Flate streams are packed and every original file is rebuilt', async () => {
    const archivePath = join(dir, 'mixed.nzip');
    const res = await createPrunedArchive(archivePath, [...PDF, ...DOCX]);
    const byName = new Map(res.manifest.entries.map((e) => [e.name, e]));
    expect(res.manifest.matchMode).toBe(MATCH_MODE.UNPACKED_SOLID);
    expect(res.manifest.flatePack!.chunks).toBeGreaterThan(0);
    expect(res.manifest.flatePack!.compressedSize).toBeLessThan(
      res.manifest.flatePack!.uncompressedSize
    );
    for (const p of PDF) {
      const entry = byName.get(basename(p))!;
      expect(entry.mode).toBe('parts');
      expect(entry.stats!.container).toBe('pdf');
      expect(entry.restoredParts!.some((r) => (r.flatePieces ?? 0) > 0)).toBe(true);
    }
    for (const p of DOCX) expect(byName.get(basename(p))!.mode).toBe('parts');

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expectSameFiles(outDir, [...PDF, ...DOCX]);
  });

  test('subset-identical Flate fonts are stored once and rebuilt byte-for-byte', async () => {
    const font = Buffer.alloc(5000);
    for (let i = 0; i < font.length; i++) font[i] = i % 251;
    const a = buildPdf([
      { dict: '/Length1 5000 /Filter /FlateDecode', body: encodeZlibStream(font) },
      { dict: '/Filter /FlateDecode', body: encodeZlibStream(Buffer.from('page-a '.repeat(400))) },
    ]);
    const b = buildPdf(
      [
        {
          dict: '/Filter /FlateDecode',
          body: encodeZlibStream(Buffer.from('page-b '.repeat(400))),
        },
        {
          dict: '/Length1 5000 /Filter /FlateDecode',
          body: encodeZlibStream(font),
          length: 'indirect',
        },
      ],
      20
    );
    const archivePath = join(dir, 'flate.nzip');
    const res = await createPrunedArchive(archivePath, [
      { name: 'a.pdf', data: a },
      { name: 'b.pdf', data: b },
    ]);
    const pieces = res.manifest.entries.reduce(
      (n, e) => n + (e.restoredParts ?? []).reduce((m, r) => m + (r.flatePieces ?? 0), 0),
      0
    );
    expect(res.manifest.flatePack!.chunks).toBeGreaterThan(0);
    expect(res.manifest.flatePack!.chunks).toBeLessThan(pieces);

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expect(readFileSync(join(outDir, 'a.pdf')).equals(a)).toBe(true);
    expect(readFileSync(join(outDir, 'b.pdf')).equals(b)).toBe(true);
  });

  test('the same stream under different object numbers and dictionaries is stored once', async () => {
    const font = fontProgram(42, 50_000);
    const a = buildPdf([
      { dict: '/Length1 80000 /Filter /FlateDecode', body: font },
      { body: fontProgram(1, 4000) },
    ]);
    const b = buildPdf(
      [
        { body: fontProgram(2, 6000), eol: '\r\n' },
        { dict: '/Length1 80000', body: font, length: 'indirect' },
      ],
      20
    );
    const res = await createPrunedArchive(join(dir, 'pdf.nzip'), [
      { name: 'a.pdf', data: a },
      { name: 'b.pdf', data: b },
    ]);
    const [item] = res.manifest.prunedItems;
    expect(res.manifest.prunedItems).toHaveLength(1);
    expect(item).toMatchObject({
      type: 'font',
      method: 0,
      compressedSize: font.length,
      refCount: 2,
    });
    expect(res.manifest.entries[1].restoredParts!.map((r) => r.name)).toEqual(['21 0 obj']);
    expect(res.archiveSize).toBeLessThan(a.length + b.length - font.length / 2);

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(join(dir, 'pdf.nzip'), outDir)).ok).toBe(true);
    expect(readFileSync(join(outDir, 'a.pdf')).equals(a)).toBe(true);
    expect(readFileSync(join(outDir, 'b.pdf')).equals(b)).toBe(true);
  });

  test('an image stored in a .docx and embedded in a PDF is stored once', async () => {
    const jpeg = fontProgram(7, 30_000);
    const docx = buildZip([
      { name: 'word/media/image1.jpeg', data: jpeg, method: 0 },
      { name: 'word/document.xml', data: xmlPart('d', 3000) },
    ]).data;
    const pdf = buildPdf([{ dict: '/Subtype /Image /Filter /DCTDecode', body: jpeg }]);
    const archivePath = join(dir, 'cross.nzip');
    const res = await createPrunedArchive(archivePath, [
      { name: 'doc.docx', data: docx },
      { name: 'scan.pdf', data: pdf },
    ]);
    expect(res.manifest.prunedItems).toHaveLength(1);
    expect(res.manifest.prunedItems[0]).toMatchObject({ type: 'image', refCount: 2 });

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expect(readFileSync(join(outDir, 'doc.docx')).equals(docx)).toBe(true);
    expect(readFileSync(join(outDir, 'scan.pdf')).equals(pdf)).toBe(true);
  });

  test('a PDF is stored whole when PDF pruning is off', async () => {
    const font = fontProgram(42, 8_000);
    const a = buildPdf([{ dict: '/Filter /FlateDecode', body: font }]);
    const b = buildPdf([{ dict: '/Filter /FlateDecode', body: font }], 20);
    writeFileSync(join(dir, 'a.pdf'), a);
    writeFileSync(join(dir, 'b.pdf'), b);
    const report = analyzeFiles(
      [
        { name: 'a.pdf', path: join(dir, 'a.pdf') },
        { name: 'b.pdf', path: join(dir, 'b.pdf') },
      ],
      { pdf: false }
    );
    expect(report.prunableBytes).toBe(0);
    expect(report.files.every((f) => f.mode === 'plain')).toBe(true);

    const archivePath = join(dir, 'pdf-off.nzip');
    const res = await createPrunedArchive(
      archivePath,
      [
        { name: 'a.pdf', data: a },
        { name: 'b.pdf', data: b },
      ],
      { pdf: false }
    );
    expect(res.manifest.prunedItems).toHaveLength(0);
    expect(res.manifest.flatePack).toBeUndefined();
    expect(res.manifest.entries.every((e) => e.mode === 'plain')).toBe(true);

    const outDir = join(dir, 'out-off');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expect(readFileSync(join(outDir, 'a.pdf')).equals(a)).toBe(true);
    expect(readFileSync(join(outDir, 'b.pdf')).equals(b)).toBe(true);
  });

  test('buffer inputs and broken ZIPs round-trip', async () => {
    const good = buildZip([{ name: 'word/styles.xml', data: xmlPart('s', 9000) }]).data;
    const broken = good.subarray(0, good.length - 30);
    const archivePath = join(dir, 'buffers.nzip');
    const res = await createPrunedArchive(archivePath, [
      { name: 'one.docx', data: good },
      { name: 'two.docx', data: good },
      { name: 'broken.docx', data: broken },
      { name: 'empty.txt', data: Buffer.alloc(0) },
    ]);
    const byName = new Map(res.manifest.entries.map((e) => [e.name, e]));
    expect(byName.get('two.docx')!.stats!.duplicateParts).toBe(1);
    expect(byName.get('broken.docx')!.mode).toBe('plain');
    expect(byName.get('empty.txt')!.mode).toBe('plain');

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expect(readFileSync(join(outDir, 'two.docx')).equals(good)).toBe(true);
    expect(readFileSync(join(outDir, 'broken.docx')).equals(broken)).toBe(true);
    expect(readFileSync(join(outDir, 'empty.txt')).length).toBe(0);
  });

  test('file SHA-256 is stored only when asked or a Merkle root is recorded', async () => {
    const shared = xmlPart('s', 4000);
    const a = buildZip([
      { name: 'word/styles.xml', data: shared },
      { name: 'word/document.xml', data: xmlPart('a', 2000) },
    ]).data;
    const b = buildZip([
      { name: 'word/styles.xml', data: shared },
      { name: 'word/document.xml', data: xmlPart('b', 2000) },
    ]).data;
    const inputs = [
      { name: 'a.docx', data: a },
      { name: 'b.docx', data: b },
    ];
    const digest = createHash('sha256').update(a).digest();

    const omittedPath = join(dir, 'no-sha.nzip');
    const omitted = await createPrunedArchive(omittedPath, inputs);
    expect(omitted.manifest.hash).toBeUndefined();
    expect(omitted.manifest.entries.every((e) => e.sha256 === undefined)).toBe(true);
    const opened = openPrunedArchive(omittedPath);
    try {
      const entry = opened.reader.entries().find((e) => e.name === 'a.docx')!;
      expect(readSha256Extra(entry.centralExtra)).toBeNull();
      expect(decodeNzp1Header(opened.reader.readRaw(entry).compressed).rebuiltSha256).toBeNull();
    } finally {
      opened.close();
    }
    expect((await verifyPrunedArchive(omittedPath)).ok).toBe(true);

    for (const opts of [{ sha256: true }, { merkle: true }] as const) {
      const path = join(dir, opts.sha256 ? 'sha.nzip' : 'merkle.nzip');
      const res = await createPrunedArchive(path, inputs, opts);
      expect(res.manifest.hash).toBe('sha256');
      expect(Buffer.from(res.manifest.entries[0].sha256!, 'hex').equals(digest)).toBe(true);
      const recorded = openPrunedArchive(path);
      try {
        const entry = recorded.reader.entries().find((e) => e.name === 'a.docx')!;
        expect(readSha256Extra(entry.centralExtra)!.equals(digest)).toBe(true);
        expect(
          decodeNzp1Header(recorded.reader.readRaw(entry).compressed).rebuiltSha256!.equals(digest)
        ).toBe(true);
      } finally {
        recorded.close();
      }
      expect((await verifyPrunedArchive(path)).ok).toBe(true);
    }
  });

  test('deflate is used for plain entries, skeletons and the manifest', async () => {
    const notes = join(dir, 'notes.txt');
    writeFileSync(notes, 'plain text that should deflate '.repeat(40));
    const sources = [DOCX[0], DOCX[1], notes];
    const archivePath = join(dir, 'deflate.nzip');
    await createPrunedArchive(archivePath, sources, {
      compression: 'deflate',
      level: 6,
      unpack: false,
    });

    const opened = openPrunedArchive(archivePath);
    try {
      const entries = opened.reader.entries();
      expect(entries.find((e) => e.name === 'notes.txt')!.method).toBe(8);
      expect(opened.reader.getEntry(MANIFEST_NAME)!.method).toBe(8);
      const part = entries.find((e) => e.name.startsWith('META-INF/PRUNE/ITEMS/'));
      expect(part!.method).toBe(PRUNE_ITEM_METHOD);
      expect(readPruneMethodExtra(part!.centralExtra)).toBe(0);
      const codecs = entries
        .filter((e) => e.method === PRUNE_METHOD)
        .map((e) => decodeNzp1Header(opened.reader.readRaw(e).compressed).skeletonCodec);
      expect(codecs).toContain('deflate');
    } finally {
      opened.close();
    }

    const outDir = join(dir, 'out');
    expect((await extractPrunedArchive(archivePath, outDir)).ok).toBe(true);
    expectSameFiles(outDir, sources);
  });

  test('a damaged shared part fails verification', async () => {
    const archivePath = join(dir, 'damaged.nzip');
    const res = await createPrunedArchive(archivePath, DOCX, { unpack: false });
    const item = [...res.manifest.prunedItems].sort(
      (a, b) => b.compressedSize - a.compressedSize
    )[0];
    const bytes = readFileSync(archivePath);
    const nameAt = bytes.indexOf(Buffer.from(item.storeName));
    const dataStart = nameAt + Buffer.byteLength(item.storeName);
    bytes[dataStart + 10] ^= 0xff;
    writeFileSync(archivePath, bytes);

    const v = await verifyPrunedArchive(archivePath);
    expect(v.ok).toBe(false);
    expect(v.entries.filter((e) => !e.ok).length).toBe(item.refCount);
  });
});
