import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { crc32, inflateRawSync } from 'zlib';
import {
  PartCatalog,
  classifyPrunePartType,
  looksLikeZipFile,
  scanZipCentralDirectoryFromFile,
  scanZipFilesForPrune,
  scanZipLayoutFromFile,
} from '../../src/zip';
import {
  buildZip,
  fixture,
  xmlPart,
  type ZipBuildOptions,
  type ZipMemberSpec,
} from 'neozip-test-kit';

const OFFICE = fixture('office');
const DOCX = readdirSync(OFFICE)
  .filter((f) => f.endsWith('.docx'))
  .sort()
  .map((f) => join(OFFICE, f));

const sample = (): ZipMemberSpec[] => [
  { name: '[Content_Types].xml', data: xmlPart('types', 1500) },
  { name: 'word/styles.xml', data: xmlPart('styles', 20_000) },
  { name: 'word/media/image1.png', data: Buffer.alloc(3000, 7), method: 0 },
  { name: 'word/document.xml', data: xmlPart('doc', 9000) },
];

describe('ZIP central-directory scanner', () => {
  let dir: string;
  let n = 0;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-scan-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const write = (data: Buffer): string => {
    const p = join(dir, `z${n++}.zip`);
    writeFileSync(p, data);
    return p;
  };
  const build = (members: ZipMemberSpec[], opts?: ZipBuildOptions) => {
    const built = buildZip(members, opts);
    return { ...built, path: write(built.data) };
  };

  test('finds member data spans, CRC-32s and part types', () => {
    const { data, spans, path } = build(sample());
    const layout = scanZipLayoutFromFile(path);
    expect(layout.members.map((m) => [m.name, m.dataStart, m.dataEnd, m.crc32])).toEqual(
      spans.map((s) => [s.name, s.start, s.end, s.crc32])
    );
    expect(layout.partTypes).toEqual(['structure', 'style', 'image', 'content']);
    const styles = layout.members.find((m) => m.name === 'word/styles.xml')!;
    const inflated = inflateRawSync(data.subarray(styles.dataStart, styles.dataEnd));
    expect(crc32(inflated) >>> 0).toBe(styles.crc32);
    expect(styles.size).toBe(inflated.length);
  });

  test('reads data descriptors, prefixes, comments and Zip64 records', () => {
    for (const opts of [
      { prefix: Buffer.from('#!/bin/sh\nexit 0\n') },
      { comment: 'archive comment' },
      { zip64: true },
    ]) {
      const members = sample().map((m) => ({ ...m, descriptor: true }));
      const { spans, path } = build(members, opts);
      expect(scanZipLayoutFromFile(path).members.map((m) => [m.dataStart, m.dataEnd])).toEqual(
        spans.map((s) => [s.start, s.end])
      );
    }
  });

  test('detects real docx files and a prefixed ZIP, not other data', () => {
    for (const p of DOCX) expect(looksLikeZipFile(p)).toBe(true);
    expect(looksLikeZipFile(build(sample(), { prefix: Buffer.alloc(500, 0x41) }).path)).toBe(true);
    expect(looksLikeZipFile(write(Buffer.from('%PDF-1.7\n')))).toBe(false);
    expect(looksLikeZipFile(write(Buffer.alloc(0)))).toBe(false);
  });

  test('rejects broken layouts', () => {
    const { data, spans } = buildZip(sample());
    expect(() => scanZipLayoutFromFile(write(data.subarray(0, data.length - 30)))).toThrow();

    const badLocal = Buffer.from(data);
    badLocal.writeUInt32LE(0, spans[1].start - 30 - Buffer.byteLength(spans[1].name));
    expect(() => scanZipLayoutFromFile(write(badLocal))).toThrow(/local header/);

    const overlap = Buffer.from(data);
    const cdStart = overlap.readUInt32LE(overlap.length - 22 + 16);
    const firstLen = 46 + overlap.readUInt16LE(cdStart + 28);
    overlap.writeUInt32LE(0, cdStart + firstLen + 42);
    expect(() => scanZipLayoutFromFile(write(overlap))).toThrow(/overlaps/);
  });

  test('Pass 1 catalogs the shared parts of the docx fixtures', () => {
    const cd = scanZipCentralDirectoryFromFile(DOCX[0]);
    expect(cd.members.some((m) => m.name === 'word/document.xml' && m.partType === 'content')).toBe(
      true
    );
    const catalog = scanZipFilesForPrune(DOCX);
    expect(catalog.duplicates().length).toBeGreaterThan(10);
    const styles = cd.members.find((m) => m.name === 'word/styles.xml')!;
    expect(catalog.isDuplicate('style', styles.crc32)).toBe(true);
    const doc = cd.members.find((m) => m.name === 'word/document.xml')!;
    expect(catalog.isDuplicate('content', doc.crc32)).toBe(false);
  });

  test('the catalog keys on part type as well as CRC-32', () => {
    const catalog = new PartCatalog();
    catalog.record('font', 0x1234);
    catalog.record('image', 0x1234);
    expect(catalog.isDuplicate('font', 0x1234)).toBe(false);
    catalog.record('font', 0x1234);
    expect(catalog.isDuplicate('font', 0x1234)).toBe(true);
    expect(catalog.size).toBe(2);
  });

  test('part types follow member names', () => {
    expect(classifyPrunePartType('word/document.xml')).toBe('content');
    expect(classifyPrunePartType('xl/worksheets/sheet1.xml')).toBe('content');
    expect(classifyPrunePartType('ppt/slides/slide3.xml')).toBe('content');
    expect(classifyPrunePartType('content.xml')).toBe('content');
    expect(classifyPrunePartType('word/media/image1.png')).toBe('image');
    expect(classifyPrunePartType('Pictures/1000.png')).toBe('image');
    expect(classifyPrunePartType('docProps/thumbnail.jpeg')).toBe('image');
    expect(classifyPrunePartType('word/fonts/font1.odttf')).toBe('font');
    expect(classifyPrunePartType('docProps/core.xml')).toBe('metadata');
    expect(classifyPrunePartType('meta.xml')).toBe('metadata');
    expect(classifyPrunePartType('word/styles.xml')).toBe('style');
    expect(classifyPrunePartType('word/theme/theme1.xml')).toBe('theme');
    expect(classifyPrunePartType('[Content_Types].xml')).toBe('structure');
  });

  test('real docx layouts cover the file without overlaps', () => {
    for (const p of DOCX) {
      const size = readFileSync(p).length;
      const layout = scanZipLayoutFromFile(p);
      expect(layout.fileSize).toBe(size);
      expect(layout.members.at(-1)!.dataEnd).toBeLessThanOrEqual(layout.centralStart);
    }
  });
});
