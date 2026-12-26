// Compress every Florida Laws PDF and DOCX file as a standard ZIP (Deflate), a
// plain NeoZip (zstd) and a pruned NeoZip archive, then test each archive
// and report sizes and timings.
//
//   pnpm run bench:florida-laws [-v] [-- <Florida-Laws directory>]
//
// `-v` prints the scan, each duplicated part by type, and each file as the
// pruned archive is written.
//
// The directory defaults to the external corpus sets florida-laws-2025-pdf and
// florida-laws-2025-docx (Florida-Laws/ under NEOZIP_CORPUS_DIR or ~/NeoZipCorpus)
// and must contain 2025-pdf/ and 2025-docx/, or the downloaded Laws-of-Florida-2025.zip
// and Laws-of-Florida-2025-docx.zip, which are extracted to sample/florida-laws/source/.
// Archives and results.json are written to sample/florida-laws/.

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { externalSet } from 'neozip-test-kit/core';
import { ZipReaderNode, writeZipFileSync } from 'neozipkit/node';
import { createPrunedArchive } from '../dist/archive/create.js';
import { verifyPrunedArchive } from '../dist/archive/verify.js';
import { logVerified, scriptArgs, traceScan, verboseWriteOptions } from './verbose.mjs';

const root = join(import.meta.dirname, '..');
const { verbose, args } = scriptArgs();
const corpusSets = {
  pdf: externalSet('florida-laws-2025-pdf').dir,
  docx: externalSet('florida-laws-2025-docx').dir,
};
const lawsDir = args[0] ?? dirname(corpusSets.pdf);
const outDir = join(root, 'sample', 'florida-laws');

const sets = [
  {
    name: 'pdf',
    dir: args[0] ? join(lawsDir, '2025-pdf') : corpusSets.pdf,
    zip: 'Laws-of-Florida-2025.zip',
    ext: '.pdf',
  },
  {
    name: 'docx',
    dir: args[0] ? join(lawsDir, '2025-docx') : corpusSets.docx,
    zip: 'Laws-of-Florida-2025-docx.zip',
    ext: '.docx',
  },
];

const methods = [
  {
    name: 'ZIP (Deflate 6)',
    file: (set) => `${set}-deflate.zip`,
    create: (path, files) => writeZip(path, files, { method: 8, level: 6 }),
    test: testZip,
  },
  {
    name: 'NeoZip (zstd 7)',
    file: (set) => `${set}-zstd.nzip`,
    create: (path, files) => writeZip(path, files, { method: 93, level: 7 }),
    test: testZip,
  },
  {
    name: 'NeoZip + prune',
    file: (set) => `${set}-prune.nzip`,
    create: async (path, files) => {
      const res = await createPrunedArchive(path, files, verbose ? verboseWriteOptions() : {});
      if (verbose) logVerified(res);
      return res;
    },
    test: testPrune,
  },
];

mkdirSync(outDir, { recursive: true });
for (const set of sets) {
  if (existsSync(set.dir)) continue;
  const zipPath = join(lawsDir, set.zip);
  const extracted = join(outDir, 'source', basename(set.dir));
  if (!existsSync(extracted) && existsSync(zipPath)) {
    console.log(`extracting ${zipPath}`);
    unzipFile(zipPath, join(outDir, 'source'));
  }
  if (!existsSync(extracted)) {
    console.error(
      `missing ${set.dir} (and ${zipPath}); pass the Florida-Laws directory as an argument`
    );
    process.exit(2);
  }
  set.dir = extracted;
}

const results = [];
let allOk = true;
for (const set of sets) {
  const files = readdirSync(set.dir)
    .filter((name) => name.endsWith(set.ext))
    .sort()
    .map((name) => {
      const path = join(set.dir, name);
      return { name, data: readFileSync(path), mtime: statSync(path).mtime };
    });
  const input = files.reduce((n, f) => n + f.data.length, 0);
  console.log(
    `\n=== ${set.name.toUpperCase()}: ${files.length} files, ${mb(input)} (${set.dir}) ===\n`
  );
  if (verbose) {
    traceScan(files.map((file) => ({ name: file.name, path: join(set.dir, file.name) })));
  }

  const rows = [
    [
      'archive',
      'size',
      'vs input',
      'vs ZIP',
      'create',
      'create MB/s',
      'test',
      'test MB/s',
      'tested',
    ],
  ];
  let zipSize = 0;
  for (const method of methods) {
    const path = join(outDir, method.file(set.name));
    const createMs = await timed(() => method.create(path, files));
    const size = statSync(path).size;
    let tested;
    const testMs = await timed(async () => {
      tested = await method.test(path, files.length);
    });
    if (!zipSize) zipSize = size;
    allOk &&= tested.ok;
    results.push({
      set: set.name,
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
}

console.log('\n=== Summary: prune against a standard ZIP ===\n');
const summary = [['set', 'ZIP', 'prune', 'saving', 'create time', 'test time']];
for (const set of sets) {
  const zip = results.find((r) => r.set === set.name && r.archive.startsWith('ZIP'));
  const dd = results.find((r) => r.set === set.name && r.archive.endsWith('prune'));
  summary.push([
    set.name,
    mb(zip.archiveBytes),
    mb(dd.archiveBytes),
    pct(zip.archiveBytes - dd.archiveBytes, zip.archiveBytes),
    `${seconds(dd.createMs)} vs ${seconds(zip.createMs)}`,
    `${seconds(dd.testMs)} vs ${seconds(zip.testMs)}`,
  ]);
}
console.log(table(summary));

const resultsPath = join(outDir, 'results.json');
writeFileSync(
  resultsPath,
  JSON.stringify({ lawsDir, createdAt: new Date().toISOString(), results }, null, 2) + '\n'
);
console.log(`\nArchives and ${resultsPath} written to ${outDir}`);
if (!allOk) process.exitCode = 1;

function writeZip(path, files, { method, level }) {
  writeZipFileSync(
    path,
    files.map((f) => ({ name: f.name, data: f.data, mtime: f.mtime, method, level }))
  );
}

function unzipFile(zipPath, destDir) {
  const reader = ZipReaderNode.open(zipPath);
  try {
    for (const entry of reader.entries()) {
      if (entry.name.endsWith('/')) continue;
      const dest = join(destDir, entry.name);
      if (!dest.startsWith(destDir + '/')) throw new Error(`unsafe entry name ${entry.name}`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, reader.readEntry(entry));
    }
  } finally {
    reader.close();
  }
}

/** Like `unzip -t`: decompress every entry and check its size and CRC-32. */
function testZip(path, expected) {
  const reader = ZipReaderNode.open(path);
  try {
    let files = 0;
    for (const entry of reader.entries()) {
      reader.readEntry(entry);
      files++;
    }
    return files === expected
      ? { ok: true, files }
      : { ok: false, files, error: `expected ${expected} entries` };
  } catch (err) {
    return { ok: false, files: 0, error: err.message };
  } finally {
    reader.close();
  }
}

/** Rebuild every file from its recipe and check its SHA-256. */
async function testPrune(path, expected) {
  const res = await verifyPrunedArchive(path);
  const failed = res.entries.filter((e) => !e.ok);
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
