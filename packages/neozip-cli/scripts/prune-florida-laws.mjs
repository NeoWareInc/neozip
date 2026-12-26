#!/usr/bin/env node
/**
 * Compress the Florida Laws 2025 documents with the neozip CLI three ways and
 * compare them:
 *
 *   ZIP (--legacy, Deflate)   readable by stock unzip
 *   NeoZip (zstd)             default `neozip`
 *   NeoZip + prune (beta)     `neozip prune create`
 *
 * Each archive is then tested (`neozip extract -t`, `neozip prune verify`).
 * With --extract, the pruned archives are also extracted and every file is
 * byte-compared with its original.
 *
 * Usage:
 *   pnpm bench:prune-florida                              # external set florida-laws-2025-docx (or ~/Documents/Florida-Laws)
 *   pnpm bench:prune-florida -- /path/to/Florida-Laws     # contains 2025-docx/ (or direct docx dir)
 *   pnpm bench:prune-florida -- --extract                 # also extract and compare
 *   NEOZIP_BIN=neozip pnpm bench:prune-florida            # use an installed binary
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { externalSet, requireExternalSet } from 'neozip-test-kit/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const rawArgs = process.argv.slice(2).filter((a) => a !== '--');
let outDir = join(tmpdir(), 'neozip-florida-laws');
const positional = [];
let doExtract = false;

for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (a === '--extract') doExtract = true;
  else if (a === '--out' && rawArgs[i + 1]) outDir = resolve(rawArgs[++i]);
  else if (a.startsWith('--out=')) outDir = resolve(a.slice('--out='.length));
  else if (!a.startsWith('-')) positional.push(a);
}

function resolveDocxSetDir() {
  if (positional[0]) {
    const candidate = resolve(positional[0]);
    const nested = join(candidate, '2025-docx');
    return existsSync(nested) ? nested : candidate;
  }
  const ext = externalSet('florida-laws-2025-docx');
  if (ext.present) return ext.dir;
  const legacyHome = join(homedir(), 'Documents', 'Florida-Laws', '2025-docx');
  if (existsSync(legacyHome)) return legacyHome;
  return requireExternalSet('florida-laws-2025-docx').dir;
}

const docxDir = resolveDocxSetDir();

const neozip = process.env.NEOZIP_BIN
  ? process.env.NEOZIP_BIN.split(' ')
  : [process.execPath, join(ROOT, 'dist', 'src', 'index.js')];

const SETS = [{ name: 'docx', dir: docxDir, ext: '.docx' }];

const METHODS = [
  {
    name: 'ZIP (--legacy, Deflate)',
    file: (set) => `${set}-legacy.zip`,
    create: (archive, files) => ['--legacy', '-9', '-q', '-j', archive, ...files],
    test: (archive) => ['extract', '-t', '-q', archive],
  },
  {
    name: 'NeoZip (zstd)',
    file: (set) => `${set}-zstd.nzip`,
    create: (archive, files) => ['-q', '-j', archive, ...files],
    test: (archive) => ['extract', '-t', '-q', archive],
  },
  {
    name: 'NeoZip + prune',
    file: (set) => `${set}-prune.nzip`,
    create: (archive, files) => ['prune', 'create', '-q', archive, ...files],
    test: (archive) => ['prune', 'verify', '--format', 'json', archive],
  },
];

function run(argv) {
  const start = process.hrtime.bigint();
  const r = spawnSync(neozip[0], [...neozip.slice(1), ...argv], {
    cwd: outDir,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  if (r.error) throw r.error;
  return { code: r.status ?? 1, stdout: r.stdout, stderr: r.stderr, ms };
}

function fail(message, r) {
  if (r?.stderr) process.stderr.write(r.stderr);
  if (r?.stdout) process.stderr.write(r.stdout.slice(0, 4000));
  console.error(`\nFAIL: ${message}`);
  process.exit(1);
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
const pct = (part, whole) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '-');
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function table(rows) {
  const cells = rows.map((r) => r.map(String));
  const widths = cells[0].map((_, i) => Math.max(...cells.map((r) => (r[i] ?? '').length)));
  return cells
    .map((r, ri) => {
      const line = r
        .map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i])))
        .join('  ')
        .trimEnd();
      return ri === 0 ? `${line}\n${widths.map((w) => '-'.repeat(w)).join('  ')}` : line;
    })
    .join('\n');
}

if (!process.env.NEOZIP_BIN && !existsSync(neozip[1])) {
  fail('dist/src/index.js not found; run `pnpm build` first (or use `pnpm bench:prune-florida`)');
}
for (const set of SETS) {
  if (!existsSync(set.dir)) fail(`missing ${set.dir}; pass the Florida-Laws directory as an argument`);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const results = [];
for (const set of SETS) {
  const files = readdirSync(set.dir)
    .filter((n) => n.toLowerCase().endsWith(set.ext))
    .sort()
    .map((n) => join(set.dir, n));
  const inputBytes = files.reduce((n, f) => n + statSync(f).size, 0);
  console.log(`\n=== ${set.name.toUpperCase()}: ${files.length} files, ${mb(inputBytes)} (${set.dir}) ===`);

  const rows = [['archive', 'size', 'vs input', 'vs ZIP', 'create', 'test', 'tested']];
  let zipSize = 0;
  for (const method of METHODS) {
    const archive = join(outDir, method.file(set.name));
    process.stdout.write(`  ${method.name}: creating…`);
    const created = run(method.create(archive, files));
    if (created.code !== 0) fail(`${method.name} create exited ${created.code}`, created);
    const size = statSync(archive).size;

    process.stdout.write(' testing…');
    const tested = run(method.test(archive));
    if (tested.code !== 0) fail(`${method.name} test exited ${tested.code}`, tested);
    let testedFiles = files.length;
    if (method.name.endsWith('prune')) {
      const res = JSON.parse(tested.stdout);
      testedFiles = res.entries.filter((e) => e.ok).length;
      if (!res.ok || testedFiles !== files.length) fail(`${archive}: verified ${testedFiles} of ${files.length}`);
    }
    console.log(' done');

    if (!zipSize) zipSize = size;
    results.push({
      set: set.name,
      archive: method.name,
      path: archive,
      files: files.length,
      inputBytes,
      archiveBytes: size,
      createMs: Math.round(created.ms),
      testMs: Math.round(tested.ms),
    });
    rows.push([
      method.name,
      mb(size),
      pct(size, inputBytes),
      pct(size, zipSize),
      seconds(created.ms),
      seconds(tested.ms),
      `ok (${testedFiles})`,
    ]);
  }
  console.log('\n' + table(rows));

  if (doExtract) {
    const archive = join(outDir, `${set.name}-prune.nzip`);
    const restoredDir = join(outDir, `${set.name}-restored`);
    const ex = run(['prune', 'extract', '--format', 'json', '-d', restoredDir, archive]);
    if (ex.code !== 0) fail(`prune extract exited ${ex.code}`, ex);
    let identical = 0;
    for (const f of files) {
      const restored = join(restoredDir, f.slice(set.dir.length + 1));
      if (!existsSync(restored)) fail(`missing after extract: ${restored}`);
      if (sha256(f) !== sha256(restored)) fail(`differs after extract: ${restored}`);
      identical++;
    }
    console.log(`\n  extract: ${identical} of ${files.length} files identical to the originals (${seconds(ex.ms)})`);
  }
}

console.log('\n=== Summary: NeoZip + prune against a standard ZIP ===\n');
const summary = [['set', 'ZIP', 'NeoZip', 'prune', 'saving vs ZIP', 'saving vs NeoZip']];
for (const set of SETS) {
  const [zip, zstd, prune] = METHODS.map((m) => results.find((r) => r.set === set.name && r.archive === m.name));
  summary.push([
    set.name,
    mb(zip.archiveBytes),
    mb(zstd.archiveBytes),
    mb(prune.archiveBytes),
    pct(zip.archiveBytes - prune.archiveBytes, zip.archiveBytes),
    pct(zstd.archiveBytes - prune.archiveBytes, zstd.archiveBytes),
  ]);
}
console.log(table(summary));

const resultsPath = join(outDir, 'results.json');
writeFileSync(
  resultsPath,
  JSON.stringify({ docxDir, createdAt: new Date().toISOString(), results }, null, 2) + '\n',
);
console.log(`\nArchives and results.json written to ${outDir}`);
console.log('Times include CLI start-up (one process per command).');
