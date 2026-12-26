// Full-corpus regression: create + verify against the external corpus sets
// (test-corpus/external/MANIFEST.json) with per-set size gates.
//
//   pnpm run bench:corpus            (also run by `pnpm test:corpus`)
//   NEOZIP_CORPUS_DIR=/path pnpm run bench:corpus
//
// PRUNE_CORPUS_OUT overrides the output directory (default sample/corpus/).

import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { externalCorpusRoot, externalSet } from 'neozip-test-kit/core';
import { createPrunedArchive } from '../dist/archive/create.js';
import { verifyPrunedArchive } from '../dist/archive/verify.js';

const root = externalCorpusRoot();
const outDir = process.env.PRUNE_CORPUS_OUT || join(import.meta.dirname, '..', 'sample', 'corpus');

if (!existsSync(root)) {
  console.error(`NeoZipCorpus not found at ${root}`);
  process.exit(2);
}

const sets = [
  {
    // Larkspur house-template set (50 files): docs + current .dotx/.xltx/.potx.
    name: 'small-business-template-corpus',
    files: externalSet('small-business-templates').files,
    // Library + PDF pruning measured ~72.6% on this set; gate below that.
    minSaving: 0.6,
  },
  {
    // Android/iPhone subset of zip-container (versioned APK/AAB/IPA releases).
    name: 'mobile-app-corpus',
    files: externalSet('mobile-apps').files,
    minSaving: 0,
  },
  {
    name: 'epub-dickens',
    files: externalSet('dickens-epub').files,
    minSaving: 0,
  },
];

function formatElapsed(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(0).padStart(2, '0');
  return `${m}:${s}`;
}

/** In-place progress line for createPrunedArchive `onProgress`. */
function makeProgress(label) {
  const started = Date.now();
  let lastDraw = 0;
  let lastLine = '';
  const tty = process.stdout.isTTY;
  const draw = (text, force = false) => {
    const now = Date.now();
    const minGap = tty ? 100 : 5000;
    if (!force && now - lastDraw < minGap) return;
    lastDraw = now;
    const line = `  ${label} ${text}  (${formatElapsed(now - started)})`;
    lastLine = line;
    if (tty) process.stdout.write(`\r${line}\x1b[K`);
    else console.log(line);
  };
  return {
    onProgress(p) {
      const pct = p.ratio != null ? `${Math.round(p.ratio * 100)}%` : '';
      const file = p.file ? ` ${basename(p.file)}` : '';
      draw(`${p.phase} ${pct}${file}`.trim());
    },
    finish() {
      if (tty && lastLine) process.stdout.write('\n');
    },
  };
}

mkdirSync(outDir, { recursive: true });
let allOk = true;
const results = [];

for (const set of sets) {
  if (set.files.length === 0) {
    console.log(`skip ${set.name}: no files`);
    continue;
  }
  const input = set.files.reduce((n, f) => n + statSync(f).size, 0);
  const archive = join(outDir, `${set.name}.nzip`);
  console.log(`\n=== ${set.name}: ${set.files.length} files, ${(input / 1024 / 1024).toFixed(2)} MB ===`);
  const progress = makeProgress('create');
  const t0 = process.hrtime.bigint();
  const created = await createPrunedArchive(archive, set.files, {
    verify: true,
    onProgress: progress.onProgress,
  });
  const createMs = Number(process.hrtime.bigint() - t0) / 1e6;
  progress.finish();
  process.stdout.write('  verify…');
  const verified = await verifyPrunedArchive(archive);
  if (process.stdout.isTTY) process.stdout.write('\r\x1b[K');
  else process.stdout.write('\n');
  const saving = 1 - created.archiveSize / input;
  const ok = verified.ok && saving + 1e-9 >= set.minSaving;
  allOk &&= ok;
  console.log(
    `  archive ${(created.archiveSize / 1024 / 1024).toFixed(2)} MB  saving ${(saving * 100).toFixed(1)}%` +
      `  create ${(createMs / 1000).toFixed(2)} s  verify ${verified.ok ? 'ok' : 'FAIL'}` +
      (ok ? '' : `  (gate ${(set.minSaving * 100).toFixed(1)}%)`)
  );
  results.push({
    name: set.name,
    files: set.files.length,
    inputBytes: input,
    archiveBytes: created.archiveSize,
    saving,
    createMs: Math.round(createMs),
    verified: verified.ok,
    ok,
  });
}

writeFileSync(join(outDir, 'results.json'), JSON.stringify({ root, results }, null, 2) + '\n');
console.log(`\nWrote ${join(outDir, 'results.json')}`);
if (!allOk) process.exitCode = 1;
