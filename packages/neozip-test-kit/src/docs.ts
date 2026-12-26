import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { noise, zipFromPairs } from './zip.js';

export interface PdfStreamSpec {
  /** Dictionary entries other than `/Length`, e.g. `/Length1 900`. */
  dict?: string;
  body: Buffer;
  /** `direct` (default) writes `/Length n`, `indirect` writes `/Length k 0 R`, `none` omits it. */
  length?: 'direct' | 'indirect' | 'none';
  eol?: '\n' | '\r\n';
}

/**
 * Builds a small PDF with one object per stream, an indirect length object
 * where asked, and a classic cross-reference table. `firstObject` shifts the
 * object numbers so the same streams can sit under different numbers.
 */
export function buildPdf(streams: PdfStreamSpec[], firstObject = 1): Buffer {
  const chunks: Buffer[] = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let size = chunks[0].length;
  const offsets: number[] = [];
  const push = (b: Buffer | string): void => {
    const buf = typeof b === 'string' ? Buffer.from(b, 'latin1') : b;
    chunks.push(buf);
    size += buf.length;
  };
  let num = firstObject;
  for (const s of streams) {
    const eol = s.eol ?? '\n';
    const objNum = num++;
    const lengthObj = s.length === 'indirect' ? num++ : 0;
    const len =
      s.length === 'none' ? '' : s.length === 'indirect' ? `/Length ${lengthObj} 0 R` : `/Length ${s.body.length}`;
    offsets.push(size);
    push(`${objNum} 0 obj\n<< ${len} ${s.dict ?? ''} >>\nstream${eol}`);
    push(s.body);
    push(`${eol}endstream\nendobj\n`);
    if (lengthObj) {
      offsets.push(size);
      push(`${lengthObj} 0 obj\n${s.body.length}\nendobj\n`);
    }
  }
  const xref = size;
  push(`xref\n${firstObject} ${offsets.length}\n`);
  for (const o of offsets) push(`${String(o).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${num} >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

/** Deterministic bytes that look like a compressed font program. */
export function fontProgram(seed: number, size: number): Buffer {
  return noise(seed, size);
}

/** One-page PDF that embeds `font` as a TrueType program; readable by PDF parsers. */
export function samplePdf(pageText: string, font: Buffer): Buffer {
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Buffer | string) => {
    const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1');
    parts.push(buf);
    size += buf.length;
  };
  const obj = (n: number, body: string, stream?: Buffer) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    push(body);
    if (stream) {
      push('\nstream\n');
      push(stream);
      push('\nendstream');
    }
    push('\nendobj\n');
  };
  const content = Buffer.from(`BT /F1 24 Tf 72 720 Td (${pageText}) Tj ET`, 'latin1');

  push('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(
    3,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  );
  obj(4, `<< /Length ${content.length} >>`, content);
  obj(5, '<< /Type /Font /Subtype /TrueType /BaseFont /Sample /FontDescriptor 6 0 R >>');
  obj(6, '<< /Type /FontDescriptor /FontName /Sample /FontFile2 7 0 R >>');
  obj(7, `<< /Length ${font.length} /Length1 ${font.length} >>`, font);

  const xref = size;
  const count = offsets.length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** Write `count` PDFs into `dir` that embed the same 48 KB font program. */
export function writeSamplePdfs(dir: string, count = 2): string[] {
  mkdirSync(dir, { recursive: true });
  const font = noise(23, 48 * 1024);
  const files: string[] = [];
  for (let i = 1; i <= count; i++) {
    const file = join(dir, `statement-${i}.pdf`);
    writeFileSync(file, samplePdf(`Statement ${i}`, font));
    files.push(file);
  }
  return files;
}

/**
 * Write `count` .docx-style containers into `dir` that share styles, a font and
 * a theme, each with its own word/document.xml. Returns the file paths.
 */
export function writeSampleDocs(dir: string, count = 3): string[] {
  mkdirSync(dir, { recursive: true });
  const styles = `<?xml version="1.0"?><w:styles>${'<w:style w:type="paragraph"/>'.repeat(200)}</w:styles>`;
  const font = noise(7, 48 * 1024);
  const theme = `<?xml version="1.0"?><a:theme name="Office">${noise(11, 4096).toString('base64')}</a:theme>`;
  const files: string[] = [];
  for (let i = 1; i <= count; i++) {
    const doc = `<?xml version="1.0"?><w:document><w:body><w:p>Report ${i}: quarterly revenue grew in region ${i}.</w:p></w:body></w:document>`;
    const file = join(dir, `report-${i}.docx`);
    writeFileSync(
      file,
      zipFromPairs([
        ['[Content_Types].xml', `<?xml version="1.0"?><Types id="${i}"/>`],
        ['word/document.xml', doc],
        ['word/styles.xml', styles],
        ['word/fonts/sample.ttf', font],
        ['word/theme/theme1.xml', theme],
      ]),
    );
    files.push(file);
  }
  return files;
}
