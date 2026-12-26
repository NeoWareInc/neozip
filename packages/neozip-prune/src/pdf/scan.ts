/**
 * Pass 1 PDF stream scanner.
 *
 * A PDF has no table of parts with checksums, so the scanner reads the file
 * once, front to back, through a fixed-size window. Each `stream` ... `endstream`
 * body becomes a part, typed from its object dictionary, with the CRC-32 of its
 * stored bytes. Only the bodies are parts: object numbers and dictionaries
 * differ between files and stay in the document.
 *
 * A wrong guess here can only cost sharing, never correctness: restore splices
 * the exact cut bytes back and checks the rebuilt file's SHA-256.
 */

import { closeSync, fstatSync, openSync, readSync } from 'fs';
import { crc32 as zlibCrc32 } from 'zlib';
import type { PrunePartType } from '../zip/classify';

export interface PdfPart {
  /** `"<num> <gen> obj"`, or `"@<offset>"` when no object header was found. */
  name: string;
  type: PrunePartType;
  /** CRC-32 of the stored stream bytes. */
  crc32: number;
  dataStart: number;
  /** Exclusive. */
  dataEnd: number;
}

export interface PdfLayout {
  fileSize: number;
  /** Stream bodies sorted by `dataStart`, at least `minPartSize` bytes each. */
  parts: PdfPart[];
  /** All stream bodies found, including those below `minPartSize`. */
  streams: number;
}

export interface PdfScanOptions {
  /** Smaller streams stay in the document: an item costs more than it saves (default 256). */
  minPartSize?: number;
}

const DEFAULT_MIN_PART_SIZE = 256;
const WINDOW = 1024 * 1024;
const STEP = 64 * 1024;
/** How far before `stream` the object header and dictionary are looked for. */
const DICT_LOOKBACK = 4096;
const HEADER_PROBE = 1024;

const STREAM = Buffer.from('stream', 'latin1');
const ENDSTREAM = Buffer.from('endstream', 'latin1');
const PDF_MAGIC = Buffer.from('%PDF-', 'latin1');

const CR = 0x0d;
const LF = 0x0a;

/** Reads a file through one cached window so nearby reads do not hit the disk again. */
class Window {
  private buf = Buffer.alloc(0);
  private start = 0;

  constructor(
    private readonly fd: number,
    readonly size: number
  ) {}

  slice(from: number, to: number): Buffer {
    from = Math.max(0, from);
    to = Math.min(this.size, to);
    if (to <= from) return Buffer.alloc(0);
    if (from < this.start || to > this.start + this.buf.length) {
      const start = Math.max(0, from - DICT_LOOKBACK);
      const len = Math.min(this.size - start, Math.max(WINDOW, to - start));
      const buf = Buffer.allocUnsafe(len);
      let pos = 0;
      while (pos < len) {
        const n = readSync(this.fd, buf, pos, len - pos, start + pos);
        if (n <= 0) break;
        pos += n;
      }
      this.buf = buf.subarray(0, pos);
      this.start = start;
    }
    return this.buf.subarray(from - this.start, to - this.start);
  }

  /** Offset of the first `needle` at or after `from`, or -1. */
  find(needle: Buffer, from: number): number {
    for (let pos = from; pos < this.size; pos += STEP) {
      const chunk = this.slice(pos, pos + STEP + needle.length - 1);
      const i = chunk.indexOf(needle);
      if (i >= 0) return pos + i;
    }
    return -1;
  }
}

function isWhite(c: number): boolean {
  return c === 0x20 || c === LF || c === CR || c === 0x09 || c === 0x0c || c === 0x00;
}

/**
 * True when the first filter is FlateDecode. A stream whose first filter is
 * something else is left stored: inflating it would not yield the raw bytes.
 * Accepts `/Filter /FlateDecode`, `/Filter /Fl`, and arrays that start with
 * FlateDecode (optionally after whitespace or an empty prefix).
 */
export function isFlateDecode(dict: string): boolean {
  return (
    /\/Filter\s*\/(FlateDecode|Fl)\b/.test(dict) ||
    /\/Filter\s*\[\s*\/(FlateDecode|Fl)\b/.test(dict)
  );
}

/** True when the dictionary carries `/DecodeParms` (predictor / columns). */
export function hasDecodeParms(dict: string): boolean {
  return /\/DecodeParms\b/.test(dict) || /\/DP\b/.test(dict);
}

/** True when the PDF declares `/Encrypt` anywhere in a probe window. */
export function pdfLooksEncrypted(data: Buffer): boolean {
  return data.includes(Buffer.from('/Encrypt', 'latin1'));
}

/** Part type of a stream from its dictionary text. */
export function classifyPdfStream(dict: string): PrunePartType {
  if (/\/Type\s*\/(XRef|ObjStm)\b/.test(dict)) return 'structure';
  if (/\/Subtype\s*\/Image\b/.test(dict)) return 'image';
  if (
    /\/Length[123]\b/.test(dict) ||
    /\/Subtype\s*\/(Type1C|CIDFontType0C|OpenType)\b/.test(dict)
  ) {
    return 'font';
  }
  if (/\/Type\s*\/Metadata\b/.test(dict)) return 'metadata';
  if (/\/N\s+[134]\b/.test(dict) && !/\/(Type|Subtype)\b/.test(dict)) return 'style';
  return 'content';
}

/** True when the first kilobyte holds a `%PDF-` header. */
export function looksLikePdfFromFd(fd: number, size: number): boolean {
  const head = Buffer.allocUnsafe(Math.min(size, HEADER_PROBE));
  const n = head.length > 0 ? readSync(fd, head, 0, head.length, 0) : 0;
  return head.subarray(0, n).indexOf(PDF_MAGIC) >= 0;
}

export function looksLikePdfFile(filePath: string): boolean {
  const fd = openSync(filePath, 'r');
  try {
    return looksLikePdfFromFd(fd, fstatSync(fd).size);
  } finally {
    closeSync(fd);
  }
}

export function scanPdfLayoutFromFd(
  fd: number,
  fileSize: number,
  opts: PdfScanOptions = {}
): PdfLayout {
  const minPartSize = opts.minPartSize ?? DEFAULT_MIN_PART_SIZE;
  const w = new Window(fd, fileSize);
  const parts: PdfPart[] = [];
  let streams = 0;
  let pos = 0;

  for (;;) {
    const at = w.find(STREAM, pos);
    if (at < 0) break;
    pos = at + STREAM.length;

    const before = w.slice(at - DICT_LOOKBACK, at);
    let b = before.length;
    while (b > 0 && isWhite(before[b - 1])) b--;
    if (b < 2 || before[b - 1] !== 0x3e || before[b - 2] !== 0x3e) continue;

    let dataStart = at + STREAM.length;
    const eol = w.slice(dataStart, dataStart + 2);
    if (eol[0] === CR && eol[1] === LF) dataStart += 2;
    else if (eol[0] === LF || eol[0] === CR) dataStart += 1;
    else continue;

    const text = before.toString('latin1');
    let header: RegExpExecArray | null = null;
    for (const m of text.matchAll(/(\d+)\s+(\d+)\s+obj\b/g)) header = m;
    const dict = header ? text.slice(header.index + header[0].length) : text;
    const name = header ? `${header[1]} ${header[2]} obj` : `@${at}`;

    let dataEnd = -1;
    const len = /\/Length\s+(\d+)(\s+\d+\s+R)?/.exec(dict);
    if (len && !len[2]) {
      const end = dataStart + Number(len[1]);
      if (end <= fileSize) {
        const tail = w.slice(end, end + 2 + ENDSTREAM.length);
        let t = 0;
        while (t < 2 && (tail[t] === CR || tail[t] === LF)) t++;
        if (tail.subarray(t, t + ENDSTREAM.length).equals(ENDSTREAM)) dataEnd = end;
      }
    }
    if (dataEnd < 0) {
      const end = w.find(ENDSTREAM, dataStart);
      if (end < 0) break;
      const tail = w.slice(Math.max(dataStart, end - 2), end);
      const last = tail[tail.length - 1];
      let cut = 0;
      if (last === LF) cut = tail.length > 1 && tail[tail.length - 2] === CR ? 2 : 1;
      else if (last === CR) cut = 1;
      dataEnd = end - cut;
    }

    streams++;
    pos = dataEnd;
    if (dataEnd - dataStart < minPartSize) continue;
    let crc = 0;
    for (let p = dataStart; p < dataEnd; p += STEP) {
      crc = zlibCrc32(w.slice(p, Math.min(dataEnd, p + STEP)), crc);
    }
    parts.push({
      name,
      type: classifyPdfStream(dict),
      crc32: crc >>> 0,
      dataStart,
      dataEnd,
    });
  }

  return { fileSize, parts, streams };
}

export function scanPdfLayoutFromFile(filePath: string, opts?: PdfScanOptions): PdfLayout {
  const fd = openSync(filePath, 'r');
  try {
    return scanPdfLayoutFromFd(fd, fstatSync(fd).size, opts);
  } finally {
    closeSync(fd);
  }
}
