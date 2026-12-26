#!/usr/bin/env node
/**
 * Compression benchmark for NeoZip: deflate, zstd, deflate+prune, zstd+prune.
 *
 * Measures, per dataset and method:
 *   - archive size and Cmpr (same as `neozip list`: savings %, rounded)
 *   - compression speed (create)
 *   - test speed (`extract -t` or `prune verify`)
 *   - unzip speed (`extract -d`; prune archives rebuild via method 0xD0)
 *
 * Writes a Markdown report and results.json under the output directory.
 *
 * Datasets (extensible — append to DATASETS below). Each entry may list
 * `roots` (candidate parent dirs). With no --root, every dataset is resolved
 * from its own roots; missing corpora are skipped. --root forces one parent
 * for the selected dataset(s).
 *
 * Office-only corpora (DOCX / other ZIP-based Office). PDFs are omitted —
 * prune stores them whole, so they do not show pruning gains.
 *
 * Usage:
 *   pnpm bench:compression
 *   pnpm bench:compression -- --dataset florida-laws-2025-docx
 *   pnpm bench:compression -- --root ~/Documents --dataset office-samples
 *   NEOZIP_BIN=neozip pnpm bench:compression
 *
 * Prune methods pass `--compression deflate|zstd` so plain leftovers, small
 * skeletons and the manifest use that algorithm. Shared Office parts stay
 * as their original stored bytes.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { externalCorpusRoot, externalSet } from 'neozip-test-kit/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(tmpdir(), 'neozip-compression-bench');

const HOME = homedir();
const CORPUS_ROOT = externalCorpusRoot();
const FLORIDA_ROOTS = [
  dirname(externalSet('florida-laws-2025-docx').dir),
  join(CORPUS_ROOT, 'Florida-Laws'),
  join(ROOT, 'documents', 'Florida-Laws'),
  join(HOME, 'Documents', 'Florida-Laws'),
];
const DOCUMENTS_ROOTS = [CORPUS_ROOT, join(HOME, 'Documents')];

/**
 * @typedef {{
 *   id: string,
 *   label: string,
 *   relativeDir: string,
 *   roots?: string[],
 *   ext?: string,
 *   exts?: string[],
 *   recursive?: boolean,
 *   notes?: string,
 * }} Dataset
 */

/** Office corpora only (`roots` = candidate parents for `relativeDir`). */
const DATASETS = /** @type {Dataset[]} */ ([
  {
    id: 'florida-laws-2025-docx',
    label: 'Florida Laws 2025 (DOCX)',
    relativeDir: '2025-docx',
    roots: FLORIDA_ROOTS,
    ext: '.docx',
  },
  {
    id: 'florida-laws-2025-docx-msword',
    label: 'Florida Laws 2025 (DOCX from Microsoft Word)',
    relativeDir: '2025-docx-msword',
    roots: FLORIDA_ROOTS,
    ext: '.docx',
    notes:
      'Microsoft Word “Save As” DOCX of the Florida Laws 2025 PDFs (same chapters as 2025-pdf / 2025-docx). Useful to compare prune sharing on Word-authored structure vs the original DOCX set.',
  },
  {
    id: 'office-samples',
    label: 'Office samples (documents/office-samples)',
    relativeDir: 'office-samples',
    roots: DOCUMENTS_ROOTS,
    // ZIP-based Office formats prune can part-match.
    exts: ['.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp', '.odg'],
  },
  {
    id: 'small-business-templates',
    label: 'Small Business Templates (external corpus)',
    relativeDir: '.',
    roots: [externalSet('small-business-templates').dir],
    recursive: true,
    exts: ['.docx', '.xlsx', '.pptx'],
  },
  {
    id: 'dickens-epub',
    label: 'Charles Dickens EPUBs (external corpus)',
    relativeDir: '.',
    roots: [externalSet('dickens-epub').dir],
    ext: '.epub',
  },
]);

/**
 * Compression methods. `engine` groups methods that share one underlying
 * create/test/unzip implementation (used so prune is measured once).
 *
 * @typedef {{
 *   id: string,
 *   label: string,
 *   engine: string,
 *   archiveName: (datasetId: string) => string,
 *   create: (archive: string, files: string[]) => string[],
 *   test: (archive: string) => string[],
 *   unzip: (archive: string, outDir: string) => string[],
 *   parseTestCount?: (stdout: string, expected: number) => number,
 * }} Method
 */

const METHODS = /** @type {Method[]} */ ([
  {
    id: 'deflate',
    label: 'deflate',
    engine: 'deflate',
    archiveName: (id) => `${id}-deflate.zip`,
    create: (archive, files) => ['--deflate', '-9', '-q', '-j', archive, ...files],
    test: (archive) => ['extract', '-t', '-q', archive],
    unzip: (archive, outDir) => ['extract', '-o', '-q', '-d', outDir, archive],
  },
  {
    id: 'zstd',
    label: 'zstd',
    engine: 'zstd',
    archiveName: (id) => `${id}-zstd.nzip`,
    create: (archive, files) => ['-9', '-q', '-j', archive, ...files],
    test: (archive) => ['extract', '-t', '-q', archive],
    unzip: (archive, outDir) => ['extract', '-o', '-q', '-d', outDir, archive],
  },
  {
    id: 'deflate+prune',
    label: 'deflate+prune',
    engine: 'prune-deflate',
    archiveName: (id) => `${id}-prune-deflate.nzip`,
    create: (archive, files) => [
      'prune',
      'create',
      '--compression',
      'deflate',
      '--no-verify',
      '-q',
      '--level',
      '9',
      archive,
      ...files,
    ],
    test: (archive) => ['extract', '-t', '-q', archive],
    unzip: (archive, outDir) => ['extract', '-o', '-q', '-d', outDir, archive],
  },
  {
    id: 'zstd+prune',
    label: 'zstd+prune',
    engine: 'prune-zstd',
    archiveName: (id) => `${id}-prune-zstd.nzip`,
    create: (archive, files) => [
      'prune',
      'create',
      '--compression',
      'zstd',
      '--no-verify',
      '-q',
      '--level',
      '9',
      archive,
      ...files,
    ],
    test: (archive) => ['extract', '-t', '-q', archive],
    unzip: (archive, outDir) => ['extract', '-o', '-q', '-d', outDir, archive],
  },
]);

const argv = process.argv.slice(2).filter((a) => a !== '--');
const flags = new Map();
const positionals = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--root' || a === '--dataset' || a === '--out') {
    flags.set(a.slice(2), argv[++i]);
  } else if (a.startsWith('--root=')) flags.set('root', a.slice('--root='.length));
  else if (a.startsWith('--dataset=')) flags.set('dataset', a.slice('--dataset='.length));
  else if (a.startsWith('--out=')) flags.set('out', a.slice('--out='.length));
  else if (a === '-h' || a === '--help') flags.set('help', true);
  else if (a.startsWith('-')) {
    console.error(`Unknown option: ${a}`);
    process.exit(10);
  } else positionals.push(a);
}

if (flags.get('help')) {
  console.log(`Usage: node scripts/compression-bench.mjs [--root DIR] [--dataset ID] [--out DIR]

Datasets: ${DATASETS.map((d) => d.id).join(', ')}
Methods:  ${METHODS.map((m) => m.id).join(', ')}`);
  process.exit(0);
}

const outDir = resolve(flags.get('out') ?? OUT);
const datasetFilter = flags.get('dataset');

/** Optional global root from CLI / env (overrides per-dataset roots). */
function forcedRoot() {
  if (flags.get('root')) return resolve(flags.get('root'));
  if (positionals[0]) return resolve(positionals[0]);
  if (process.env.COMPRESSION_BENCH_ROOT) return resolve(process.env.COMPRESSION_BENCH_ROOT);
  return null;
}

/**
 * Resolve a dataset to an on-disk directory.
 * @param {Dataset} ds
 * @returns {{ root: string, dir: string } | null}
 */
function resolveDatasetDir(ds) {
  const forced = forcedRoot();
  const roots = forced
    ? [forced]
    : ds.roots?.length
      ? ds.roots
      : FLORIDA_ROOTS;
  for (const root of roots) {
    const dir = ds.relativeDir === '.' ? resolve(root) : resolve(root, ds.relativeDir);
    if (existsSync(dir) && statSync(dir).isDirectory()) {
      return { root: resolve(root), dir };
    }
  }
  return null;
}

const neozip = process.env.NEOZIP_BIN
  ? process.env.NEOZIP_BIN.split(' ')
  : ['node', join(ROOT, 'dist/src/index.js')];

function fail(message, r) {
  if (r?.stderr) process.stderr.write(r.stderr);
  if (r?.stdout) process.stderr.write(String(r.stdout).slice(0, 4000));
  console.error(`\nFAIL: ${message}`);
  process.exit(1);
}

function run(argvCmd) {
  const start = process.hrtime.bigint();
  const r = spawnSync(neozip[0], [...neozip.slice(1), ...argvCmd], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  if (r.error) throw r.error;
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '', ms };
}

const mb = (n) => (n / 1024 / 1024).toFixed(2);
/** Same Cmpr formula as `neozip list` / createZip: savings percent, floored at 0. */
const cmprPct = (compressed, uncompressed) =>
  uncompressed > 0 ? Math.max(0, Math.round((1 - compressed / uncompressed) * 100)) : 0;
const seconds = (ms) => (ms / 1000).toFixed(2);
const rate = (bytes, ms) => (ms > 0 ? (bytes / 1024 / 1024 / (ms / 1000)).toFixed(2) : '-');

function datasetExts(ds) {
  if (ds.exts?.length) return ds.exts.map((e) => e.toLowerCase());
  if (ds.ext) return [ds.ext.toLowerCase()];
  return null;
}

function listFiles(dir, exts, recursive = false) {
  /** @type {string[]} */
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (n.startsWith('.')) continue;
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (recursive) walk(p);
        continue;
      }
      if (!st.isFile()) continue;
      if (exts) {
        const lower = n.toLowerCase();
        if (!exts.some((e) => lower.endsWith(e))) continue;
      }
      out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

function inputBytes(files) {
  return files.reduce((n, f) => n + statSync(f).size, 0);
}

if (!process.env.NEOZIP_BIN && !existsSync(neozip[1])) {
  fail('dist/src/index.js not found; run `pnpm build` first (or use `pnpm bench:compression`)');
}

const requested = DATASETS.filter((d) => !datasetFilter || d.id === datasetFilter);
if (requested.length === 0) {
  fail(`unknown --dataset ${datasetFilter}; choose: ${DATASETS.map((d) => d.id).join(', ')}`);
}

/** @type {{ ds: Dataset, root: string, dir: string }[]} */
const selected = [];
for (const ds of requested) {
  const resolved = resolveDatasetDir(ds);
  if (!resolved) {
    const tried = forcedRoot()
      ? [join(forcedRoot(), ds.relativeDir)]
      : (ds.roots ?? FLORIDA_ROOTS).map((r) =>
          ds.relativeDir === '.' ? r : join(r, ds.relativeDir)
        );
    if (datasetFilter) {
      fail(
        `missing dataset '${ds.id}'\nTried:\n${tried.map((p) => `  ${p}`).join('\n')}\nPass --root <parent> if the corpus lives elsewhere.`
      );
    }
    console.warn(`skip ${ds.id}: not found (tried ${tried[0]}${tried.length > 1 ? ', …' : ''})`);
    continue;
  }
  selected.push({ ds, ...resolved });
}
if (selected.length === 0) {
  fail('no datasets available on disk; install a corpus or pass --root / --dataset');
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
mkdirSync(join(outDir, 'archives'), { recursive: true });
mkdirSync(join(outDir, 'extract'), { recursive: true });

const createdAt = new Date().toISOString();
const host = {
  platform: process.platform,
  arch: process.arch,
  node: process.version,
};
/** @type {object[]} */
const results = [];

console.log(`NeoZip compression bench`);
console.log(`  root:    ${forcedRoot() ?? '(per-dataset)'}`);
console.log(`  out:     ${outDir}`);
console.log(`  neozip:  ${neozip.join(' ')}`);
console.log(`  methods: ${METHODS.map((m) => m.id).join(', ')}`);
console.log(`  datasets:${selected.map((s) => s.ds.id).join(', ')}`);
console.log(`  host:    ${host.platform}/${host.arch} Node ${host.node}`);

for (const { ds, dir } of selected) {
  const files = listFiles(dir, datasetExts(ds), ds.recursive === true);
  if (files.length === 0) {
    console.warn(`skip ${ds.id}: no matching files in ${dir}`);
    continue;
  }
  const bytes = inputBytes(files);
  console.log(`\n=== ${ds.label}: ${files.length} files, ${mb(bytes)} MB (${dir}) ===`);

  /** @type {Map<string, object>} */
  const engineCache = new Map();

  for (const method of METHODS) {
    if (engineCache.has(method.engine)) {
      const shared = engineCache.get(method.engine);
      const row = {
        ...shared,
        method: method.id,
        label: method.label,
        sharedEngineWith: shared.method,
      };
      results.push(row);
      console.log(
        `  ${method.label}: shared with ${shared.method} (same prune engine; see report note)`
      );
      continue;
    }

    const archive = join(outDir, 'archives', method.archiveName(ds.id));
    const extractDir = join(outDir, 'extract', `${ds.id}-${method.engine}`);

    process.stdout.write(`  ${method.label}: compress…`);
    const created = run(method.create(archive, files));
    if (created.code !== 0) fail(`${method.label} create exited ${created.code}`, created);
    const archiveBytes = statSync(archive).size;

    process.stdout.write(' test…');
    const tested = run(method.test(archive));
    if (tested.code !== 0) fail(`${method.label} test exited ${tested.code}`, tested);
    let testedFiles = files.length;
    if (method.parseTestCount) {
      try {
        testedFiles = method.parseTestCount(tested.stdout, files.length);
      } catch (err) {
        fail(`${method.label} test: ${err.message}`, tested);
      }
    }

    rmSync(extractDir, { recursive: true, force: true });
    mkdirSync(extractDir, { recursive: true });
    process.stdout.write(' unzip…');
    const unzipped = run(method.unzip(archive, extractDir));
    if (unzipped.code !== 0) fail(`${method.label} unzip exited ${unzipped.code}`, unzipped);
    console.log(' done');

    const row = {
      dataset: ds.id,
      datasetLabel: ds.label,
      datasetDir: dir,
      method: method.id,
      label: method.label,
      engine: method.engine,
      files: files.length,
      inputBytes: bytes,
      archivePath: archive,
      archiveBytes,
      ratioPct: cmprPct(archiveBytes, bytes),
      compressMs: Math.round(created.ms),
      compressMBps: Number(rate(bytes, created.ms)),
      testMs: Math.round(tested.ms),
      testMBps: Number(rate(bytes, tested.ms)),
      unzipMs: Math.round(unzipped.ms),
      unzipMBps: Number(rate(bytes, unzipped.ms)),
      testedFiles,
      ok: true,
    };
    engineCache.set(method.engine, row);
    results.push(row);
  }
}

function mdTable(headers, rows) {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  return [line(headers), sep, ...rows.map((r) => line(r))].join('\n');
}

function methodRows(datasetId) {
  return results.filter((r) => r.dataset === datasetId);
}

const reportLines = [];
reportLines.push('# NeoZip compression bench');
reportLines.push('');
reportLines.push(`Generated: **${createdAt}**`);
reportLines.push('');
reportLines.push('## Environment');
reportLines.push('');
reportLines.push(
  `- **Datasets root:** \`${forcedRoot() ?? 'per-dataset (see paths below)'}\``
);
reportLines.push(`- **NeoZip:** \`${neozip.join(' ')}\``);
reportLines.push(`- **Host:** ${host.platform}/${host.arch}, Node ${host.node}`);
reportLines.push(`- **Level:** 9 (deflate / zstd / prune plain leftovers)`);
reportLines.push(
  '- **Prune create:** `--no-verify` so compress time excludes the post-create restore check; verify is timed separately as **test**.'
);
reportLines.push('');
reportLines.push('## Methods');
reportLines.push('');
reportLines.push('| Method | Create | Test | Unzip |');
reportLines.push('| --- | --- | --- | --- |');
reportLines.push('| deflate | `neozip --deflate -9` | `neozip extract -t` | `neozip extract -d` |');
reportLines.push('| zstd | `neozip -9` (default zstd) | `neozip extract -t` | `neozip extract -d` |');
reportLines.push(
  '| deflate+prune | `neozip prune create --compression deflate --no-verify --level 9` | `neozip extract -t` | `neozip extract -d` |'
);
reportLines.push(
  '| zstd+prune | `neozip prune create --compression zstd --no-verify --level 9` | `neozip extract -t` | `neozip extract -d` |'
);
reportLines.push('');
reportLines.push(
  '> **Note on prune methods:** Shared Office parts stay as their original stored bytes. `--compression` selects the algorithm for plain leftovers, small skeletons, and the manifest (`deflate` = ZIP method 8, `zstd` = method 93). Test/unzip use `neozip extract` (auto-rebuilds method `0xD0`).'
);
reportLines.push(
  '> **Cmpr:** compression savings percent, same formula as `neozip list` (`round((1 − archive/input) × 100)`, floored at 0). Higher is better.'
);
reportLines.push('');
reportLines.push('## Corpora notes');
reportLines.push('');
reportLines.push(
  '- **Florida Laws 2025 (DOCX):** original chapter DOCX set under `2025-docx/`.'
);
reportLines.push(
  '- **Florida Laws 2025 (DOCX from Microsoft Word):** `2025-docx-msword/` — Microsoft Word saved DOCX versions of the Florida Laws 2025 PDFs (same chapters as the PDF set).'
);
reportLines.push(
  '- **Office samples:** mixed ZIP-based Office files under `~/Documents/office-samples`.'
);
reportLines.push('');
reportLines.push('## Results by dataset');
reportLines.push('');

const reported = selected.filter((s) => methodRows(s.ds.id).length > 0);

for (const { ds, dir } of reported) {
  const rows = methodRows(ds.id);
  const bytes = rows[0]?.inputBytes ?? 0;
  reportLines.push(`### ${ds.label}`);
  reportLines.push('');
  reportLines.push(`- **Path:** \`${dir}\``);
  reportLines.push(`- **Files:** ${rows[0]?.files ?? 0}`);
  reportLines.push(`- **Input size:** ${mb(bytes)} MB`);
  if (ds.notes) reportLines.push(`- **Notes:** ${ds.notes}`);
  reportLines.push('');
  reportLines.push(
    mdTable(
      [
        'Method',
        'Archive (MB)',
        'Cmpr',
        'Compress (s)',
        'Compress MB/s',
        'Test (s)',
        'Test MB/s',
        'Unzip (s)',
        'Unzip MB/s',
      ],
      rows.map((r) => [
        r.label,
        mb(r.archiveBytes),
        `${r.ratioPct}%`,
        seconds(r.compressMs),
        String(r.compressMBps),
        seconds(r.testMs),
        String(r.testMBps),
        seconds(r.unzipMs),
        String(r.unzipMBps),
      ])
    )
  );
  reportLines.push('');
}

reportLines.push('## Cross-method size summary');
reportLines.push('');
reportLines.push(
  mdTable(
    ['Dataset', 'deflate', 'zstd', 'deflate+prune', 'zstd+prune', 'Best'],
    reported.map(({ ds }) => {
      const rows = methodRows(ds.id);
      const byId = Object.fromEntries(rows.map((r) => [r.method, r]));
      const sizes = METHODS.map((m) => byId[m.id]?.archiveBytes ?? Infinity);
      const bestIdx = sizes.indexOf(Math.min(...sizes));
      const best = METHODS[bestIdx]?.label ?? '-';
      return [
        ds.label,
        `${mb(byId.deflate.archiveBytes)} MB`,
        `${mb(byId.zstd.archiveBytes)} MB`,
        `${mb(byId['deflate+prune'].archiveBytes)} MB`,
        `${mb(byId['zstd+prune'].archiveBytes)} MB`,
        best,
      ];
    })
  )
);
reportLines.push('');
reportLines.push('## Speed summary (compress MB/s)');
reportLines.push('');
reportLines.push(
  mdTable(
    ['Dataset', 'deflate', 'zstd', 'deflate+prune', 'zstd+prune'],
    reported.map(({ ds }) => {
      const rows = methodRows(ds.id);
      const byId = Object.fromEntries(rows.map((r) => [r.method, r]));
      return [
        ds.label,
        String(byId.deflate.compressMBps),
        String(byId.zstd.compressMBps),
        String(byId['deflate+prune'].compressMBps),
        String(byId['zstd+prune'].compressMBps),
      ];
    })
  )
);
reportLines.push('');
reportLines.push('## Adding datasets');
reportLines.push('');
reportLines.push(
  'Edit `DATASETS` in `scripts/compression-bench.mjs`. Each entry needs `id`, `label`, `relativeDir`, optional `roots`, and `ext`/`exts`. Missing corpora are skipped unless `--dataset` names them. Then re-run `pnpm bench:compression`.'
);
reportLines.push('');
reportLines.push('Times include CLI process start-up (one process per command).');
reportLines.push('');

const reportPath = join(outDir, 'REPORT.md');
const jsonPath = join(outDir, 'results.json');
writeFileSync(reportPath, reportLines.join('\n'));
writeFileSync(
  jsonPath,
  JSON.stringify(
    {
      createdAt,
      root: forcedRoot(),
      outDir,
      host,
      neozip: neozip.join(' '),
      datasets: reported.map(({ ds, dir }) => ({ id: ds.id, dir })),
      methods: METHODS.map((m) => m.id),
      results,
    },
    null,
    2
  ) + '\n'
);

console.log(`\nReport:  ${reportPath}`);
console.log(`JSON:    ${jsonPath}`);
console.log(`Archives: ${join(outDir, 'archives')}`);
