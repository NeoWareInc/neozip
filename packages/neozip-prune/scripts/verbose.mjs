// -v / --verbose trace for the prune scripts.
//
// Pass 1 lists each file's parts and every (partType, crc32) that occurs more
// than once, grouped as font, image, style, theme, metadata, structure, and
// content. Pass 2 logs each document as it is written. After verify, the
// shared items actually stored are listed by the same types.

import { basename } from 'node:path';
import { planLayout } from '../dist/archive/layout.js';
import { PRUNE_PART_TYPES } from '../dist/zip/index.js';

/** Drop pnpm's `--` and recognize `-v` / `--verbose`. Remaining args stay in order. */
export function scriptArgs(argv = process.argv.slice(2)) {
  const verbose = argv.includes('-v') || argv.includes('--verbose');
  const args = argv.filter((a) => a !== '--' && a !== '-v' && a !== '--verbose');
  return { verbose, args };
}

/** `{ name, path }` rows from path strings or inputs that still remember a path. */
export function asScanInputs(files) {
  const out = [];
  for (const file of files) {
    if (typeof file === 'string') {
      out.push({ name: basename(file), path: file });
      continue;
    }
    if (file.path) out.push({ name: file.name, path: file.path });
  }
  return out;
}

/**
 * Print Pass 1. Returns nothing; create still does its own scan.
 * A repeated `(partType, crc32)` is a duplicate. When the stored method or
 * sizes differ, the line says the copies stay in each file.
 */
export function traceScan(inputs) {
  const groups = new Map();
  console.log("Pass 1: list each file's parts and count (partType, crc32)\n");
  for (const input of inputs) {
    let planned;
    try {
      planned = planLayout(input.path, { pdf: true });
    } catch (err) {
      console.log(`  ${input.name}  plain  ${err.message}`);
      continue;
    }
    const { layout, reason } = planned;
    if (!layout) {
      console.log(`  ${input.name}  plain  ${reason}`);
      continue;
    }
    const counts = Object.fromEntries(PRUNE_PART_TYPES.map((type) => [type, 0]));
    for (const part of layout.parts) {
      counts[part.type] = (counts[part.type] ?? 0) + 1;
      const crc = part.crc32 >>> 0;
      const key = `${part.type}:${crc.toString(16).padStart(8, '0')}`;
      let group = groups.get(key);
      if (!group) {
        group = { type: part.type, crc, hits: [] };
        groups.set(key, group);
      }
      group.hits.push({
        file: input.name,
        part: part.name,
        method: part.method,
        compressedSize: part.compressedSize,
        size: part.size,
      });
    }
    const tally = PRUNE_PART_TYPES.filter((type) => counts[type] > 0)
      .map((type) => `${type} ${counts[type]}`)
      .join(', ');
    console.log(
      `  ${input.name}  ${layout.container}  ${layout.parts.length} parts` +
        (tally ? `  ${tally}` : '')
    );
  }

  console.log('\nDuplicated parts by type');
  const rows = [['type', 'shared parts', 'copies', 'avoided']];
  const shared = [];
  for (const type of PRUNE_PART_TYPES) {
    const dups = [...groups.values()].filter(
      (group) => group.type === type && group.hits.length > 1
    );
    let copies = 0;
    let avoided = 0;
    for (const group of dups) {
      copies += group.hits.length;
      const first = group.hits[0];
      const same = group.hits.every(
        (hit) =>
          hit.method === first.method &&
          hit.compressedSize === first.compressedSize &&
          hit.size === first.size
      );
      if (same) avoided += first.compressedSize * (group.hits.length - 1);
      shared.push({ ...group, same });
    }
    rows.push([type, String(dups.length), String(copies), kb(avoided)]);
  }
  console.log(table(rows));

  for (const type of PRUNE_PART_TYPES) {
    const dups = shared.filter((group) => group.type === type);
    if (dups.length === 0) continue;
    console.log(`\n  ${type}`);
    dups.sort(
      (a, b) =>
        b.hits[0].compressedSize * (b.hits.length - 1) -
        a.hits[0].compressedSize * (a.hits.length - 1)
    );
    for (const group of dups) {
      const crc = group.crc.toString(16).padStart(8, '0');
      const first = group.hits[0];
      const note = group.same
        ? `method ${first.method}`
        : 'stored bytes differ, each copy stays in its file';
      console.log(`    ${crc}  ${kb(first.compressedSize)}  ${note}  ×${group.hits.length}`);
      for (const hit of group.hits) {
        const sizeNote = group.same ? '' : `  ${kb(hit.compressedSize)} method ${hit.method}`;
        console.log(`      ${hit.file}  ${hit.part}${sizeNote}`);
      }
    }
  }
  console.log('');
}

/** `onEntry` logger for Pass 2. Prints the section header once. */
export function verboseWriteOptions() {
  console.log('Pass 2: store each shared part once, cut it out, then verify\n');
  return {
    onEntry(entry) {
      if (entry.mode === 'plain') {
        console.log(`  ${entry.name}  plain  ${entry.reason ?? 'plain entry'}`);
        return;
      }
      const restored = entry.restoredParts ?? [];
      const flate = restored.reduce((n, part) => n + (part.flatePieces ?? 0), 0);
      const stats = entry.stats;
      const kept = stats?.keptDuplicates ? `, ${stats.keptDuplicates} kept (bytes differ)` : '';
      const flateNote = flate > 0 ? `, ${flate} flate pieces` : '';
      console.log(
        `  ${entry.name}  ${stats?.container ?? 'parts'}  ${stats?.parts ?? 0} parts, ` +
          `${restored.length} restored${flateNote}${kept}`
      );
    },
  };
}

/** After create returns, the rebuild check has passed. Record what was stored. */
export function logVerified(result) {
  const manifest = result.manifest;
  console.log('\nVerified: each rebuilt file matches its size and CRC-32.');
  console.log(
    `matchMode ${manifest.matchMode}  shared items ${manifest.prunedItems.length}` +
      (manifest.flatePack
        ? `  experimental Flate pack ${manifest.flatePack.chunks} chunks, ${kb(manifest.flatePack.compressedSize)} storing ${kb(manifest.flatePack.uncompressedSize)} inflated`
        : '')
  );
  logStoredByType(manifest);
  logFlateByType(manifest);
}

function logStoredByType(manifest) {
  console.log('\nShared items stored once, by type');
  const rows = [['type', 'items', 'uses', 'stored', 'avoided']];
  for (const type of PRUNE_PART_TYPES) {
    const items = manifest.prunedItems.filter((item) => item.type === type);
    const uses = items.reduce((n, item) => n + item.refCount, 0);
    const stored = items.reduce((n, item) => n + item.compressedSize, 0);
    const avoided = items.reduce((n, item) => n + item.compressedSize * (item.refCount - 1), 0);
    rows.push([type, String(items.length), String(uses), kb(stored), kb(avoided)]);
  }
  console.log(table(rows));
  if (manifest.prunedItems.length === 0 && manifest.flatePack) {
    console.log('No whole part was stored once. Shared PDF streams went into the Flate pack.');
  }
  for (const type of PRUNE_PART_TYPES) {
    const items = manifest.prunedItems
      .filter((item) => item.type === type)
      .sort((a, b) => b.compressedSize * (b.refCount - 1) - a.compressedSize * (a.refCount - 1));
    if (items.length === 0) continue;
    console.log(`\n  ${type}`);
    for (const item of items) {
      const crc = (item.crc32 >>> 0).toString(16).padStart(8, '0');
      console.log(
        `    ${item.storeName.split('/').pop()}  crc ${crc}  ${kb(item.compressedSize)}  ×${item.refCount}`
      );
      for (const entry of manifest.entries) {
        for (const part of entry.restoredParts ?? []) {
          if (
            part.flatePieces ||
            part.type !== item.type ||
            part.crc32 >>> 0 !== item.crc32 >>> 0
          ) {
            continue;
          }
          console.log(`      ${entry.name}  ${part.name}`);
        }
      }
    }
  }
}

function logFlateByType(manifest) {
  const streams = [];
  for (const entry of manifest.entries) {
    for (const part of entry.restoredParts ?? []) {
      if (!part.flatePieces) continue;
      streams.push({ file: entry.name, part });
    }
  }
  if (streams.length === 0) return;
  console.log('\nExperimental Flate rebuilds, by type');
  const rows = [['type', 'streams', 'pieces']];
  for (const type of PRUNE_PART_TYPES) {
    const ofType = streams.filter((row) => row.part.type === type);
    if (ofType.length === 0) continue;
    const pieces = ofType.reduce((n, row) => n + row.part.flatePieces, 0);
    rows.push([type, String(ofType.length), String(pieces)]);
  }
  console.log(table(rows));
  for (const type of PRUNE_PART_TYPES) {
    const split = streams.filter((row) => row.part.type === type && row.part.flatePieces > 1);
    if (split.length === 0) continue;
    console.log(`\n  ${type}`);
    for (const row of split) {
      console.log(`    ${row.file}  ${row.part.name}  ${row.part.flatePieces} pieces`);
    }
  }
  console.log('');
}

function kb(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function table(rows) {
  const cells = rows.map((row) => row.map(String));
  const widths = cells[0].map((_, i) => Math.max(...cells.map((row) => (row[i] ?? '').length)));
  return cells
    .map((row, ri) => {
      const line = row
        .map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i])))
        .join('  ')
        .trimEnd();
      return ri === 0 ? `${line}\n${widths.map((w) => '-'.repeat(w)).join('  ')}` : line;
    })
    .join('\n');
}
