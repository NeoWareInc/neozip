import { statSync } from 'fs';
import type { PrunePartType } from '../zip/classify';
import { formatPartKey } from '../zip/scan-cd';
import { resolveInputs, type FileInput } from './inputs';
import { planLayout, type LayoutPart } from './layout';
import type { PartContainer } from './manifest';

export interface AnalyzeFile {
  name: string;
  size: number;
  mode: 'parts' | 'plain';
  container?: PartContainer;
  parts?: number;
  reason?: string;
}

export interface PartTotals {
  parts: number;
  /** Stored bytes. */
  bytes: number;
  duplicates: number;
  duplicateBytes: number;
}

/** Parts with the same name across all inputs (ZIP member names, or PDF stream types). */
export interface AnalyzePart extends PartTotals {
  name: string;
  count: number;
}

export interface AnalyzeReport {
  files: AnalyzeFile[];
  inputBytes: number;
  byType: Partial<Record<PrunePartType, PartTotals>>;
  /** Parts by name, most duplicated bytes first. */
  parts: AnalyzePart[];
  /** Stored bytes that part pruning would remove from the documents. */
  prunableBytes: number;
}

export interface AnalyzeOptions {
  /** Part-prune PDF stream bodies. Default true. */
  pdf?: boolean;
}

function emptyTotals(): PartTotals {
  return { parts: 0, bytes: 0, duplicates: 0, duplicateBytes: 0 };
}

/**
 * Dry run of Pass 1: lists each input's parts (ZIP Central Directory, or PDF
 * stream bodies) and counts parts whose `(partType, crc32)` and stored sizes
 * match an earlier part.
 */
export function analyzeFiles(files: readonly FileInput[], opts: AnalyzeOptions = {}): AnalyzeReport {
  const seen = new Set<string>();
  const out: AnalyzeFile[] = [];
  const byType: Partial<Record<PrunePartType, PartTotals>> = {};
  const byName = new Map<string, AnalyzePart>();
  let inputBytes = 0;
  let prunableBytes = 0;

  const count = (name: string, m: LayoutPart): void => {
    const key = `${formatPartKey(m.type, m.crc32)}:${m.method}:${m.compressedSize}:${m.size}`;
    const dup = seen.has(key);
    seen.add(key);
    const t = (byType[m.type] ??= emptyTotals());
    let row = byName.get(name);
    if (!row) {
      row = { name, count: 0, ...emptyTotals() };
      byName.set(name, row);
    }
    row.count++;
    for (const s of [t, row]) {
      s.parts++;
      s.bytes += m.compressedSize;
      if (dup) {
        s.duplicates++;
        s.duplicateBytes += m.compressedSize;
      }
    }
    if (dup) prunableBytes += m.compressedSize;
  };

  for (const input of resolveInputs(files)) {
    if (!input.path) throw new Error(`analyze needs a path for ${input.name}`);
    const size = statSync(input.path).size;
    inputBytes += size;
    const { layout, reason } = planLayout(input.path, { pdf: opts.pdf });
    if (!layout) {
      out.push({ name: input.name, size, mode: 'plain', reason });
      continue;
    }
    for (const m of layout.parts) {
      count(layout.container === 'pdf' ? `PDF ${m.type} stream` : m.name, m);
    }
    out.push({
      name: input.name,
      size,
      mode: 'parts',
      container: layout.container,
      parts: layout.parts.length,
    });
  }

  const parts = [...byName.values()].sort(
    (a, b) => b.duplicateBytes - a.duplicateBytes || b.bytes - a.bytes || (a.name < b.name ? -1 : 1)
  );
  return { files: out, inputBytes, byType, parts, prunableBytes };
}
