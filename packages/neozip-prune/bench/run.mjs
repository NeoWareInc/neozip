// Benchmark: per-file NeoZip (zstd level 7) vs a part-pruned neozip-prune archive.
//
//   node bench/run.mjs [-v] [<files or directories...>]
//
// With no paths, the small corpus is benchmarked twice: the ZIP containers
// (.docx), then the PDFs. `-v` prints the scan, each duplicated part by type,
// and each file as it is written. Run `pnpm run build` first (the `bench`
// script does).

import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeZipFileSync } from 'neozipkit/node';
import { createPrunedArchive } from '../dist/archive/create.js';
import { extractPrunedArchive } from '../dist/archive/extract.js';
import { fixtureSets } from '../scripts/fixtures.mjs';
import {
  asScanInputs,
  logVerified,
  scriptArgs,
  traceScan,
  verboseWriteOptions,
} from '../scripts/verbose.mjs';

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const time = async (fn) => {
  const t = process.hrtime.bigint();
  const r = await fn();
  return [r, Number(process.hrtime.bigint() - t) / 1e6];
};

/** Compare plain NeoZip with a part-pruned archive; returns true when every file extracted exactly. */
export async function runBench(paths, opts = {}) {
  const files = paths
    .flatMap((p) =>
      statSync(p).isDirectory()
        ? readdirSync(p)
            .filter((f) => !f.startsWith('.'))
            .sort()
            .map((f) => join(p, f))
        : [p]
    )
    .filter((f) => statSync(f).isFile());
  if (files.length === 0) throw new Error('no files to benchmark');

  const dir = mkdtempSync(join(tmpdir(), 'nzd-bench-'));
  try {
    return await measure(files, dir, opts.verbose === true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function measure(files, dir, verbose) {
  const input = files.reduce((n, f) => n + statSync(f).size, 0);
  if (verbose) traceScan(asScanInputs(files));

  const plainPath = join(dir, 'plain.nzip');
  const [, plainMs] = await time(() =>
    writeZipFileSync(
      plainPath,
      files.map((f) => ({ name: basename(f), data: readFileSync(f), method: 93, level: 7 }))
    )
  );
  const plain = statSync(plainPath).size;

  const prunedPath = join(dir, 'pruned.nzip');
  const [pruned, prunedMs] = await time(() =>
    createPrunedArchive(prunedPath, files, verbose ? verboseWriteOptions() : {})
  );
  if (verbose) logVerified(pruned);
  const [x, xMs] = await time(() => extractPrunedArchive(prunedPath, join(dir, 'x')));

  const rows = [
    ['method', 'size', 'vs input', 'vs plain', 'create ms', 'extract ms', 'verified'],
    ['input files', kb(input), '100.0%', '', '', '', ''],
    ['plain NeoZip (zstd 7)', kb(plain), pct(plain, input), '100.0%', plainMs.toFixed(0), '', ''],
    [
      'neozip-prune',
      kb(pruned.archiveSize),
      pct(pruned.archiveSize, input),
      pct(pruned.archiveSize, plain),
      prunedMs.toFixed(0),
      xMs.toFixed(0),
      String(x.ok),
    ],
    ['  shared parts', kb(pruned.prunedItemBytes), '', '', '', '', ''],
    ['  skeletons', kb(pruned.skeletonBytes), '', '', '', '', ''],
    ['  plain entries', kb(pruned.plainBytes), '', '', '', '', ''],
  ];
  console.log(`${files.length} files\n`);
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  for (const r of rows) {
    console.log(
      r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ')
    );
  }
  return x.ok;
}

function pct(a, b) {
  return b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '-';
}

function isDirectRun() {
  const entry = process.argv[1];
  return entry != null && resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
  const { verbose, args: given } = scriptArgs();
  const sets =
    given.length > 0
      ? [{ title: null, dir: null, paths: given }]
      : fixtureSets();
  let ok = true;
  for (const set of sets) {
    if (set.title) console.log(`\n=== ${set.title} ===\n`);
    ok = (await runBench(set.paths ?? [set.dir], { verbose })) && ok;
  }
  if (!ok) process.exitCode = 1;
}
