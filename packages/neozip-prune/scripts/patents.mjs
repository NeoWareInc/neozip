// Restore every PDF and Office file under a Patents directory and check the
// rebuilt bytes against the original SHA-256. This is the check for PDF writers
// other than the Florida Laws set.
//
//   pnpm run bench:patents [-v] [-- <Patents directory>]
//
// `-v` prints the scan, each duplicated part by type, and each file as the
// pruned archive is written.
//
// The directory defaults to the external corpus set `patents` (AshkayPatents/
// under NEOZIP_CORPUS_DIR or ~/NeoZipCorpus). Archives and results.json are
// written to sample/patents/. A file that does not rebuild byte for byte fails the run.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { externalSet } from 'neozip-test-kit/core';
import { writeZipFileSync, ZipReaderNode } from 'neozipkit/node';
import { archiveInfo } from '../dist/archive/info.js';
import { createPrunedArchive } from '../dist/archive/create.js';
import { verifyPrunedArchive } from '../dist/archive/verify.js';
import {
  asScanInputs,
  logVerified,
  scriptArgs,
  traceScan,
  verboseWriteOptions,
} from './verbose.mjs';

const root = join(import.meta.dirname, '..');
const { verbose, args } = scriptArgs();
const patentsDir = args[0] ?? externalSet('patents').dir;
const outDir = join(root, 'sample', 'patents');
const EXTENSIONS = new Set(['.pdf', '.docx', '.pptx', '.xlsx']);

if (!existsSync(patentsDir) || !statSync(patentsDir).isDirectory()) {
  console.error(`missing Patents directory: ${patentsDir}`);
  process.exit(2);
}

const found = walk(patentsDir);
if (found.length === 0) {
  console.error(`no PDF or Office files in ${patentsDir}`);
  process.exit(2);
}

const files = found.map((file) => ({
  ...file,
  data: readFileSync(file.path),
}));
const input = files.reduce((n, file) => n + file.data.length, 0);
mkdirSync(outDir, { recursive: true });

console.log(`\n=== PATENTS: ${files.length} files, ${mb(input)} (${patentsDir}) ===\n`);
if (verbose) traceScan(asScanInputs(files));

const methods = [
  {
    name: 'ZIP (Deflate 6)',
    file: 'patents-deflate.zip',
    create: (path) => writeZip(path, files, { method: 8, level: 6 }),
    test: testZip,
  },
  {
    name: 'NeoZip (zstd 7)',
    file: 'patents-zstd.nzip',
    create: (path) => writeZip(path, files, { method: 93, level: 7 }),
    test: testZip,
  },
  {
    name: 'NeoZip + prune',
    file: 'patents-prune.nzip',
    create: async (path) => {
      const res = await createPrunedArchive(path, files, verbose ? verboseWriteOptions() : {});
      if (verbose) logVerified(res);
      return res;
    },
    test: testPrune,
  },
];

const results = [];
const rows = [
  ['archive', 'size', 'vs input', 'vs ZIP', 'create', 'create MB/s', 'test', 'test MB/s', 'tested'],
];
let zipSize = 0;
let allOk = true;
for (const method of methods) {
  const path = join(outDir, method.file);
  const createMs = await timed(() => method.create(path));
  const size = statSync(path).size;
  let tested;
  const testMs = await timed(async () => {
    tested = await method.test(path, files.length);
  });
  if (!zipSize) zipSize = size;
  allOk &&= tested.ok;
  results.push({
    archive: method.name,
    path,
    files: files.length,
    inputBytes: input,
    archiveBytes: size,
    createMs: Math.round(createMs),
    testMs: Math.round(testMs),
    tested,
  });
  rows.push([
    method.name,
    mb(size),
    pct(size, input),
    pct(size, zipSize),
    seconds(createMs),
    rate(input, createMs),
    seconds(testMs),
    rate(input, testMs),
    tested.ok ? `ok (${tested.files})` : `FAILED: ${tested.error}`,
  ]);
}
console.log(table(rows));

const prunePath = join(outDir, 'patents-prune.nzip');
const info = archiveInfo(prunePath);
const verified = await verifyPrunedArchive(prunePath);
const byName = new Map(verified.entries.map((entry) => [entry.name, entry]));
const manifestByName = new Map((info.manifest?.entries ?? []).map((entry) => [entry.name, entry]));
const fileRows = [['file', 'size', 'restore', 'mode', 'flate pieces']];
let flateFiles = 0;
for (const file of files) {
  const outcome = byName.get(file.name);
  const manifest = manifestByName.get(file.name);
  const flatePieces = (manifest?.restoredParts ?? []).reduce(
    (n, part) => n + (part.flatePieces ?? 0),
    0
  );
  if (flatePieces > 0) flateFiles++;
  fileRows.push([
    file.name,
    mb(file.data.length),
    outcome?.ok ? 'ok' : `FAILED: ${outcome?.error ?? 'missing from archive'}`,
    manifest?.mode ?? '-',
    flatePieces > 0 ? String(flatePieces) : '-',
  ]);
  allOk &&= Boolean(outcome?.ok);
}
console.log('\n=== Each file, rebuilt and checked against its original ===\n');
console.log(table(fileRows));

const pack = info.manifest?.flatePack;
console.log(
  `\nmatchMode ${info.manifest?.matchMode ?? '-'}  flate files ${flateFiles}/${files.filter((f) => f.name.toLowerCase().endsWith('.pdf')).length}` +
    (pack
      ? `  pack ${pack.chunks} chunks, ${mb(pack.compressedSize)} storing ${mb(pack.uncompressedSize)} inflated`
      : '  no Flate pack')
);

const resultsPath = join(outDir, 'results.json');
writeFileSync(
  resultsPath,
  JSON.stringify(
    {
      patentsDir,
      createdAt: new Date().toISOString(),
      matchMode: info.manifest?.matchMode ?? null,
      flatePack: pack ?? null,
      flateFiles,
      results,
      files: fileRows.slice(1).map((row) => ({
        name: row[0],
        size: row[1],
        restore: row[2],
        mode: row[3],
        flatePieces: row[4],
      })),
    },
    null,
    2
  ) + '\n'
);
console.log(`\nArchives and ${resultsPath} written to ${outDir}`);
if (!allOk) process.exitCode = 1;

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) {
      out.push(...walk(path));
      continue;
    }
    const dot = name.lastIndexOf('.');
    if (dot < 0 || !EXTENSIONS.has(name.slice(dot).toLowerCase())) continue;
    out.push({ name: relative(patentsDir, path).split('\\').join('/'), path, mtime: st.mtime });
  }
  out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return out;
}

function writeZip(path, inputs, { method, level }) {
  writeZipFileSync(
    path,
    inputs.map((file) => ({
      name: file.name,
      data: file.data,
      mtime: file.mtime,
      method,
      level,
    }))
  );
}

function testZip(path, expected) {
  const reader = ZipReaderNode.open(path);
  try {
    let count = 0;
    for (const entry of reader.entries()) {
      reader.readEntry(entry);
      count++;
    }
    return count === expected
      ? { ok: true, files: count }
      : { ok: false, files: count, error: `expected ${expected} entries` };
  } catch (err) {
    return { ok: false, files: 0, error: err.message };
  } finally {
    reader.close();
  }
}

async function testPrune(path, expected) {
  const res = await verifyPrunedArchive(path);
  const failed = res.entries.filter((entry) => !entry.ok);
  if (res.ok && res.entries.length === expected) return { ok: true, files: res.entries.length };
  return {
    ok: false,
    files: res.entries.length - failed.length,
    error: failed.length ? `${failed[0].name}: ${failed[0].error}` : `expected ${expected} entries`,
  };
}

async function timed(fn) {
  const t = process.hrtime.bigint();
  await fn();
  return Number(process.hrtime.bigint() - t) / 1e6;
}

function mb(n) {
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function pct(part, whole) {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '-';
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(2)} s`;
}

function rate(bytes, ms) {
  return ms > 0 ? (bytes / 1024 / 1024 / (ms / 1000)).toFixed(1) : '-';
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
