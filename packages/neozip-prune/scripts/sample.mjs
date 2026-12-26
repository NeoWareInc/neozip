// Benchmark the small corpus twice, once for ZIP containers and once for PDFs.
// Writes sample/zip.nzip and sample/pdf.nzip, and prints each archive's Pruned
// Data Table and the Restoration Table of every document.
//
//   pnpm run bench:sample
//   pnpm run bench:sample:verbose

import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runBench } from '../bench/run.mjs';
import { createPrunedArchive } from '../dist/archive/create.js';
import { fixtureSets } from './fixtures.mjs';
import {
  asScanInputs,
  logVerified,
  scriptArgs,
  traceScan,
  verboseWriteOptions,
} from './verbose.mjs';

const { verbose } = scriptArgs();

const root = join(import.meta.dirname, '..');
const sets = fixtureSets();

mkdirSync(join(root, 'sample'), { recursive: true });
let ok = true;
for (const set of sets) {
  const files = readdirSync(set.dir)
    .filter((name) => name.endsWith(set.ext))
    .sort()
    .map((name) => join(set.dir, name));
  const out = join(root, 'sample', set.out);

  console.log(`\n=== ${set.title} ===\n`);
  ok = (await runBench([set.dir])) && ok;

  if (verbose) traceScan(asScanInputs(files));
  const res = await createPrunedArchive(out, files, verbose ? verboseWriteOptions() : {});
  if (verbose) logVerified(res);
  report(out, res.manifest);
}
if (!ok) process.exitCode = 1;

function report(path, manifest) {
  const onDisk = statSync(path).size;
  const original = manifest.entries.reduce((n, e) => n + e.size, 0);
  console.log(
    `\n${path}\n${kb(onDisk)} on disk, ${manifest.entries.length} files, ${kb(original)} original`
  );
  console.log(`${manifest.format} v${manifest.version}, written by ${manifest.tool}`);

  const plain = manifest.entries.filter((e) => e.mode === 'plain');
  if (plain.length > 0) {
    console.log(
      `\n${plain.length} files stored as plain zstd entries (${plain[0].reason ?? 'zstd'})`
    );
  }
  if (manifest.prunedItems.length === 0) return;

  console.log('\nPruned Data Table (each shared part stored once in META-INF/PRUNE/ITEMS/)');
  const itemRows = [['item', 'type', 'crc32', 'stored', 'files', 'avoided']];
  const items = [...manifest.prunedItems].sort(
    (a, b) => b.compressedSize * (b.refCount - 1) - a.compressedSize * (a.refCount - 1)
  );
  for (const it of items) {
    itemRows.push([
      it.storeName.split('/').pop(),
      it.type,
      it.crc32.toString(16).padStart(8, '0'),
      kb(it.compressedSize),
      String(it.refCount),
      kb(it.compressedSize * (it.refCount - 1)),
    ]);
  }
  console.log(table(itemRows));
  const avoided = items.reduce((n, it) => n + it.compressedSize * (it.refCount - 1), 0);
  console.log(`\nStoring shared parts once avoids ${kb(avoided)}.`);

  console.log('\nRestoration Tables (parts rebuilt into each document on extraction)');
  const rows = [['document', 'size', 'stored', 'parts', 'restored', 'restored bytes']];
  for (const e of manifest.entries.filter((x) => x.mode === 'parts')) {
    const restored = e.restoredParts ?? [];
    rows.push([
      e.name,
      kb(e.size),
      kb(e.storedSize),
      String(e.stats?.parts ?? 0),
      String(restored.length),
      kb(restored.reduce((n, r) => n + r.compressedSize, 0)),
    ]);
  }
  console.log(table(rows));
}

function kb(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function table(rows) {
  const cells = rows.map((r) => r.map(String));
  const widths = cells[0].map((_, i) => Math.max(...cells.map((r) => (r[i] ?? '').length)));
  return cells
    .map((r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  '))
    .join('\n');
}
