import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { crc32 } from 'zlib';
import { classifyPdfStream, looksLikePdfFile, scanPdfLayoutFromFile } from '../../src/pdf';
import { buildPdf, fontProgram } from 'neozip-test-kit';

describe('PDF stream scanner', () => {
  let dir: string;
  let n = 0;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nzd-pdf-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const write = (data: Buffer): string => {
    const p = join(dir, `f${n++}.pdf`);
    writeFileSync(p, data);
    return p;
  };

  test('finds each stream body exactly, however its length is given', () => {
    const bodies = [
      fontProgram(1, 3000),
      fontProgram(2, 2000),
      fontProgram(3, 1500),
      fontProgram(4, 1200),
    ];
    const pdf = buildPdf([
      { dict: '/Length1 9000', body: bodies[0] },
      { dict: '/Subtype /Image /Width 10', body: bodies[1], length: 'indirect' },
      { dict: '/Type /Metadata /Subtype /XML', body: bodies[2], length: 'none' },
      { body: bodies[3], eol: '\r\n' },
      { body: Buffer.alloc(100, 7) },
    ]);
    const layout = scanPdfLayoutFromFile(write(pdf));
    expect(layout.streams).toBe(5);
    expect(layout.parts.map((p) => p.type)).toEqual(['font', 'image', 'metadata', 'content']);
    expect(layout.parts.map((p) => p.name)).toEqual(['1 0 obj', '2 0 obj', '4 0 obj', '5 0 obj']);
    layout.parts.forEach((p, i) => {
      expect(pdf.subarray(p.dataStart, p.dataEnd).equals(bodies[i])).toBe(true);
      expect(p.crc32).toBe(crc32(bodies[i]) >>> 0);
    });
  });

  test('a direct /Length is trusted over "endstream" bytes inside the body', () => {
    const body = Buffer.concat([
      fontProgram(9, 800),
      Buffer.from('\nendstream\n'),
      fontProgram(10, 800),
    ]);
    const pdf = buildPdf([{ dict: '/Length1 1', body }]);
    const [part] = scanPdfLayoutFromFile(write(pdf)).parts;
    expect(pdf.subarray(part.dataStart, part.dataEnd).equals(body)).toBe(true);
  });

  test('classifies stream dictionaries', () => {
    expect(classifyPdfStream('/Type /XRef /W [1 2 1]')).toBe('structure');
    expect(classifyPdfStream('/Type/ObjStm /N 5')).toBe('structure');
    expect(classifyPdfStream('/Subtype /CIDFontType0C')).toBe('font');
    expect(classifyPdfStream('/N 3 /Alternate /DeviceRGB')).toBe('style');
    expect(classifyPdfStream('/Filter /FlateDecode')).toBe('content');
  });

  test('detects PDF headers', () => {
    expect(looksLikePdfFile(write(buildPdf([])))).toBe(true);
    expect(looksLikePdfFile(write(Buffer.from('PK\x03\x04 not a pdf')))).toBe(false);
    expect(looksLikePdfFile(write(Buffer.alloc(0)))).toBe(false);
  });
});
