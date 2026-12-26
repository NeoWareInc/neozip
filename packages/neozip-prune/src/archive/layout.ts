/**
 * Pass 1 part layouts. A ZIP container's parts are its members, listed by the
 * Central Directory with their CRC-32. A PDF's parts are its stream bodies,
 * found by reading the file once and hashed with CRC-32 as they are read.
 */

import { closeSync, fstatSync, openSync, readSync } from 'fs';
import { looksLikePdfFromFd, pdfLooksEncrypted, scanPdfLayoutFromFd } from '../pdf/scan';
import type { PrunePartType } from '../zip/classify';
import { looksLikeZipFile, scanZipLayoutFromFd } from '../zip/scan-cd';
import type { PartContainer } from './manifest';

export interface LayoutPart {
  /** ZIP member name, or PDF object (`"12 0 obj"`). */
  name: string;
  type: PrunePartType;
  crc32: number;
  dataStart: number;
  /** Exclusive. */
  dataEnd: number;
  /** ZIP compression method; 0 for PDF streams, whose stored bytes are the part. */
  method: number;
  compressedSize: number;
  size: number;
}

export interface PartLayout {
  container: PartContainer;
  fileSize: number;
  /** Sorted by `dataStart`, not overlapping, with at least one stored byte each. */
  parts: LayoutPart[];
}

export type PlannedLayout =
  { layout: PartLayout; reason?: undefined } | { layout: null; reason: string };

export interface PlanLayoutOptions {
  /**
   * Scan PDF stream bodies as parts. Default true. When false, a PDF is left
   * as a plain file and is not part-pruned.
   */
  pdf?: boolean;
}

export function planLayout(path: string, opts: PlanLayoutOptions = {}): PlannedLayout {
  if (looksLikeZipFile(path)) {
    const fd = openSync(path, 'r');
    try {
      const zip = scanZipLayoutFromFd(fd, fstatSync(fd).size);
      const parts: LayoutPart[] = [];
      zip.members.forEach((m, i) => {
        if (m.compressedSize === 0) return;
        parts.push({
          name: m.name,
          type: zip.partTypes[i],
          crc32: m.crc32 >>> 0,
          dataStart: m.dataStart,
          dataEnd: m.dataEnd,
          method: m.method,
          compressedSize: m.compressedSize,
          size: m.size,
        });
      });
      return { layout: { container: 'zip', fileSize: zip.fileSize, parts } };
    } catch (err) {
      return { layout: null, reason: `ZIP layout: ${(err as Error).message}` };
    } finally {
      closeSync(fd);
    }
  }

  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    if (!looksLikePdfFromFd(fd, size)) return { layout: null, reason: 'not a ZIP or PDF file' };
    if (opts.pdf === false) return { layout: null, reason: 'PDF pruning is off' };
    // Encrypted PDFs stay whole: a wrong stream cut would not rebuild safely.
    const probe = Buffer.allocUnsafe(Math.min(size, 256 * 1024));
    const n = readSync(fd, probe, 0, probe.length, 0);
    if (pdfLooksEncrypted(probe.subarray(0, n))) {
      return { layout: null, reason: 'encrypted PDF' };
    }
    const pdf = scanPdfLayoutFromFd(fd, size);
    const parts = pdf.parts.map((p) => {
      const len = p.dataEnd - p.dataStart;
      return { ...p, method: 0, compressedSize: len, size: len };
    });
    return { layout: { container: 'pdf', fileSize: size, parts } };
  } finally {
    closeSync(fd);
  }
}
