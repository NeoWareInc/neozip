#!/usr/bin/env node
/**
 * Research suite for the prune 1.0 evaluation.
 *
 * Writes {MACHINE,packages,E*,TABLES,RESULTS}.md under OS temp dir (or --out DIR).
 *
 *   pnpm bench:prune-research
 *   NEOZIP_CORPUS_DIR=/path node scripts/research-prune-suite.mjs [--out DIR]
 *   NEOZIP_BIN=neozip node scripts/research-prune-suite.mjs
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { cpus, freemem, tmpdir, totalmem } from 'node:os';
import { basename, dirname, extname, join, parse, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { externalCorpusRoot, externalSet } from 'neozip-test-kit/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const corpusRoot = externalCorpusRoot();
const outArgIdx = process.argv.indexOf('--out');
const outRoot =
  outArgIdx > 0 && process.argv[outArgIdx + 1]
    ? resolve(process.argv[outArgIdx + 1])
    : join(tmpdir(), 'neozip-research-prune');
const pkgDir = join(outRoot, 'packages');
const archivesDir = join(outRoot, 'archives');

const neozip = process.env.NEOZIP_BIN
  ? process.env.NEOZIP_BIN.split(' ')
  : [process.execPath, join(ROOT, 'bin/neozip')];

const pkgJson = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

if (!existsSync(corpusRoot)) {
  console.error(`NeoZipCorpus not found at ${corpusRoot}`);
  process.exit(2);
}

/** Minimal RFC4180-ish CSV parse (handles quoted fields). */
function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  if (!lines.length) return [];
  const parseLine = (line) => {
    const cells = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') {
        cells.push(cur);
        cur = '';
      } else cur += ch;
    }
    cells.push(cur);
    return cells;
  };
  const header = parseLine(lines[0]);
  return lines.slice(1).filter(Boolean).map((line) => {
    const cells = parseLine(line);
    const row = {};
    for (let i = 0; i < header.length; i++) row[header[i]] = cells[i] ?? '';
    return row;
  });
}

function walk(dir, { exts, filter } = {}) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) {
      if (['results', '_work', 'venv', 'logs', 'prune', 'work'].includes(name)) continue;
      out.push(...walk(path, { exts, filter }));
    } else if ((!exts || exts.has(extname(name).toLowerCase())) && (!filter || filter(path))) {
      out.push(path);
    }
  }
  return out;
}

function take(files, n) {
  return files.slice(0, n);
}

function takeBySize(files, maxBytes, maxCount) {
  const out = [];
  let bytes = 0;
  for (const f of files) {
    if (out.length >= maxCount) break;
    const sz = statSync(f).size;
    if (out.length > 0 && bytes + sz > maxBytes) continue;
    out.push(f);
    bytes += sz;
  }
  return out;
}

function inputBytes(files) {
  return files.reduce((n, f) => n + statSync(f).size, 0);
}

function writeManifest(id, story, files) {
  const relFiles = files.map((f) => (f.startsWith(corpusRoot) ? relative(corpusRoot, f) : f));
  const rows = ['path,bytes', ...files.map((f, i) => `${JSON.stringify(relFiles[i])},${statSync(f).size}`)];
  writeFileSync(join(pkgDir, `${id}.manifest.csv`), rows.join('\n') + '\n');
  writeFileSync(
    join(pkgDir, `${id}.json`),
    JSON.stringify(
      {
        id,
        story,
        corpusRoot,
        fileCount: files.length,
        inputBytes: inputBytes(files),
        files: relFiles,
      },
      null,
      2
    ) + '\n'
  );
  return files;
}

function buildPackages() {
  mkdirSync(pkgDir, { recursive: true });
  const packages = {};

  const sbtSet = externalSet('small-business-templates');
  const sbtDir = sbtSet.dir;
  packages.P1 = {
    id: 'P1',
    role: 'primary',
    story: 'Larkspur house templates — one company',
    files: writeManifest('P1', 'Larkspur house templates', [
      ...walk(join(sbtDir, 'docx')),
      ...walk(join(sbtDir, 'xlsx')),
      ...walk(join(sbtDir, 'pptx')),
      ...walk(join(sbtDir, 'pdf')),
    ]),
  };

  packages.P2 = {
    id: 'P2',
    role: 'primary',
    story: 'Bayline Mechanical synthetic — one fictional shop',
    files: writeManifest(
      'P2',
      'Bayline synthetic',
      walk(join(corpusRoot, 'small-business-corpus', 'synthetic'), {
        exts: new Set(['.docx', '.xlsx', '.pptx', '.pdf']),
      })
    ),
  };

  const flDocxMsword = join(corpusRoot, 'Florida-Laws', '2025-docx-msword');
  const flDocxDir = existsSync(flDocxMsword)
    ? flDocxMsword
    : externalSet('florida-laws-2025-docx').dir;
  const floridaDocx = take(walk(flDocxDir, { exts: new Set(['.docx']) }), 24);
  packages.P3 = {
    id: 'P3',
    role: 'primary',
    story: 'Florida Laws 2025 DOCX — 24 chapters of one series',
    files: writeManifest('P3', 'Florida Laws DOCX (24)', floridaDocx),
  };

  const flPdfDir = externalSet('florida-laws-2025-pdf').dir;
  const floridaPdf = floridaDocx
    .map((f) => join(flPdfDir, `${parse(f).name}.pdf`))
    .filter((f) => existsSync(f));
  packages.P4 = {
    id: 'P4',
    role: 'primary',
    story: 'Florida Laws 2025 PDF — same 24 chapter ids',
    files: writeManifest('P4', 'Florida Laws PDF (24)', floridaPdf),
  };

  const mobileDir = externalSet('mobile-apps').dir;
  packages.P5 = {
    id: 'P5',
    role: 'primary',
    story: 'BinaryEye APK version set (3 builds)',
    files: writeManifest(
      'P5',
      'BinaryEye APKs',
      walk(join(mobileDir, 'apk'), {
        exts: new Set(['.apk']),
      }).filter((f) => basename(f).startsWith('de.markusfisch.android.binaryeye_'))
    ),
  };

  // P6 from MANIFEST issuers
  const manifestPath = join(corpusRoot, 'small-business-corpus', 'MANIFEST.csv');
  const p6Files = [];
  if (existsSync(manifestPath)) {
    const allow = new Set(['www.mass.gov', 'education.ohio.gov']);
    for (const row of parseCsv(readFileSync(manifestPath, 'utf8'))) {
      if (row.subset !== 'real-public' || !allow.has(row.issuer)) continue;
      const abs = join(corpusRoot, 'small-business-corpus', row.path);
      if (existsSync(abs)) p6Files.push(abs);
    }
  }
  packages.P6 = {
    id: 'P6',
    role: 'primary',
    story: 'Same-issuer public: mass.gov + education.ohio.gov',
    files: writeManifest('P6', 'Same-issuer real-public', p6Files),
  };

  const napierDirs = [
    externalSet('napierone-docx').dir,
    externalSet('napierone-xlsx').dir,
    externalSet('napierone-pptx').dir,
    join(corpusRoot, 'small-business-corpus', 'real-napierone', 'pdf'),
  ];
  packages.C1 = {
    id: 'C1',
    role: 'control',
    story: 'NapierOne full — heterogeneous real Office (negative control)',
    files: writeManifest(
      'C1',
      'NapierOne full',
      napierDirs.flatMap((d) =>
        walk(d, {
          exts: new Set(['.docx', '.xlsx', '.pptx', '.pdf']),
        }),
      ),
    ),
  };

  // S1 per-type capped samples
  const s1Types = {};
  const typeRoots = [
    join(corpusRoot, 'zip-container-corpus', 'office'),
    join(corpusRoot, 'zip-container-corpus', 'browser'),
    join(corpusRoot, 'zip-container-corpus', 'developer'),
  ];
  const byExt = new Map();
  for (const root of typeRoots) {
    for (const f of walk(root)) {
      const ext = extname(f).toLowerCase().slice(1);
      if (!ext) continue;
      if (!byExt.has(ext)) byExt.set(ext, []);
      byExt.get(ext).push(f);
    }
  }
  for (const [ext, files] of [...byExt.entries()].sort()) {
    const capped = takeBySize(files.sort(), 5 * 1024 * 1024, 8);
    if (capped.length === 0) continue;
    s1Types[ext] = writeManifest(`S1-${ext}`, `zip-container .${ext} capped`, capped);
  }
  packages.S1 = { id: 'S1', role: 'secondary', story: 'Per-type lab (capped)', types: s1Types };

  return packages;
}

/** Capture stdout to a temp file — spawnSync string pipes truncate ~64 KiB here. */
function run(args, { jsonFile } = {}) {
  let stdoutFd;
  let outPath;
  if (jsonFile) {
    outPath = jsonFile;
    stdoutFd = openSync(outPath, 'w');
  }
  try {
    const r = spawnSync(neozip[0], [...neozip.slice(1), ...args], {
      cwd: ROOT,
      encoding: jsonFile ? undefined : 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: jsonFile ? ['ignore', stdoutFd, 'pipe'] : undefined,
    });
    if (r.error) throw r.error;
    if (jsonFile) {
      const stdout = readFileSync(outPath, 'utf8');
      return { ...r, stdout, stderr: r.stderr?.toString?.('utf8') ?? r.stderr ?? '' };
    }
    return r;
  } finally {
    if (stdoutFd !== undefined) closeSync(stdoutFd);
  }
}

function parseJsonOut(r) {
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

const tmpJsonDir = mkdtempSync(join(tmpdir(), 'research-prune-'));
let tmpJsonSeq = 0;
function nextJsonPath() {
  return join(tmpJsonDir, `${tmpJsonSeq++}.json`);
}

function fmtMb(n) {
  return (n / (1024 * 1024)).toFixed(2);
}

function pct(x) {
  if (!Number.isFinite(x)) return '—';
  return `${(x * 100).toFixed(1)}%`;
}

function elapsed(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  return `${(ms / 60_000).toFixed(2)} min`;
}

function createWithJson(archive, files, extraParams = {}) {
  const payload = { archive, files };
  const params = { quiet: true, ...extraParams };
  const args = [
    'prune',
    'create',
    '--format',
    'json',
    '-q',
    '--params',
    JSON.stringify(params),
    '--json',
    JSON.stringify(payload),
  ];
  const out = nextJsonPath();
  const t0 = process.hrtime.bigint();
  const r = run(args, { jsonFile: out });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { r, ms, json: parseJsonOut(r) };
}

function createZipLegacy(archive, files) {
  const t0 = process.hrtime.bigint();
  const r = run(['--legacy', '-q', archive, ...files]);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { r, ms, bytes: existsSync(archive) ? statSync(archive).size : 0 };
}

function createZstd(archive, files) {
  const t0 = process.hrtime.bigint();
  const r = run(['-q', archive, ...files]);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { r, ms, bytes: existsSync(archive) ? statSync(archive).size : 0 };
}

function verifyPrune(archive) {
  const out = nextJsonPath();
  const t0 = process.hrtime.bigint();
  const r = run(['prune', 'verify', '--format', 'json', archive], { jsonFile: out });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const json = parseJsonOut(r);
  return { r, ms, ok: r.status === 0 && json?.ok === true, json };
}

function countPruneItems(createJson) {
  const m = createJson?.manifest;
  if (!m && !createJson) {
    return { prunedItems: 0, flatePackBytes: 0, flateChunks: 0, matchMode: null, version: null };
  }
  const topItems = createJson?.prunedItems;
  const items = typeof topItems === 'number' ? topItems : Array.isArray(topItems) ? topItems.length : 0;
  return {
    prunedItems: items,
    prunedItemBytes: createJson?.prunedItemBytes ?? 0,
    flatePackBytes: m?.flatePack?.compressedSize ?? 0,
    flateChunks: m?.flatePack?.chunks ?? 0,
    matchMode: m?.matchMode ?? null,
    version: m?.version ?? null,
    skeletonBytes: createJson?.skeletonBytes,
    plainBytes: createJson?.plainBytes,
  };
}

function runE1(packages) {
  const dir = join(outRoot, 'E1-main');
  mkdirSync(dir, { recursive: true });
  mkdirSync(archivesDir, { recursive: true });
  const rows = [];

  const ids = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'C1'];
  for (const id of ids) {
    const pkg = packages[id];
    if (!pkg?.files?.length) {
      console.log(`skip ${id}: no files`);
      rows.push({ id, skipped: true, reason: 'no files' });
      continue;
    }
    const files = pkg.files;
    const input = inputBytes(files);
    console.log(`\n=== E1 ${id}: ${files.length} files, ${fmtMb(input)} MB — ${pkg.story} ===`);

    const zipPath = join(archivesDir, `${id}-zip.zip`);
    const zstdPath = join(archivesDir, `${id}-zstd.nzip`);
    const prunePath = join(archivesDir, `${id}-prune.nzip`);
    for (const p of [zipPath, zstdPath, prunePath]) {
      if (existsSync(p)) rmSync(p);
    }

    process.stdout.write('  zip…');
    const zip = createZipLegacy(zipPath, files);
    process.stdout.write(` ${fmtMb(zip.bytes)} MB (${elapsed(zip.ms)})\n`);

    process.stdout.write('  zstd…');
    const zstd = createZstd(zstdPath, files);
    process.stdout.write(` ${fmtMb(zstd.bytes)} MB (${elapsed(zstd.ms)})\n`);

    process.stdout.write('  prune…');
    const prune = createWithJson(prunePath, files);
    const archiveBytes = existsSync(prunePath)
      ? statSync(prunePath).size
      : prune.json?.archiveSize ?? 0;
    const meta = countPruneItems(prune.json);
    process.stdout.write(
      ` ${fmtMb(archiveBytes)} MB (${elapsed(prune.ms)}) status=${prune.r.status} ok=${prune.json?.ok}\n`
    );
    if (prune.r.status !== 0) {
      console.error(prune.r.stderr || prune.r.stdout?.slice(0, 800));
    }

    process.stdout.write('  verify…');
    const ver = verifyPrune(prunePath);
    process.stdout.write(` ${ver.ok ? 'ok' : 'FAIL'} (${elapsed(ver.ms)})\n`);

    const row = {
      id,
      role: pkg.role,
      story: pkg.story,
      files: files.length,
      inputBytes: input,
      zipBytes: zip.bytes,
      zstdBytes: zstd.bytes,
      pruneBytes: archiveBytes,
      savingVsInput: input ? 1 - archiveBytes / input : null,
      savingVsZip: zip.bytes ? (zip.bytes - archiveBytes) / zip.bytes : null,
      savingVsZstd: zstd.bytes ? (zstd.bytes - archiveBytes) / zstd.bytes : null,
      zipCreateMs: Math.round(zip.ms),
      zstdCreateMs: Math.round(zstd.ms),
      pruneCreateMs: Math.round(prune.ms),
      verifyMs: Math.round(ver.ms),
      ok: ver.ok && prune.json?.ok === true,
      matchMode: meta.matchMode,
      version: meta.version,
      prunedItems: meta.prunedItems,
      prunedItemBytes: meta.prunedItemBytes,
      flatePackBytes: meta.flatePackBytes,
      flateChunks: meta.flateChunks,
      skeletonBytes: meta.skeletonBytes,
      plainBytes: meta.plainBytes,
      createOk: prune.json?.ok === true,
      zipExit: zip.r.status,
      zstdExit: zstd.r.status,
      pruneExit: prune.r.status,
    };
    rows.push(row);
    console.log(
      `  → vs ZIP ${pct(row.savingVsZip)}  vs zstd ${pct(row.savingVsZstd)}  matchMode=${meta.matchMode}`
    );
  }

  writeFileSync(join(dir, 'results.json'), JSON.stringify({ rows }, null, 2) + '\n');
  return rows;
}

function runE2(packages) {
  const dir = join(outRoot, 'E2-ablation');
  mkdirSync(dir, { recursive: true });
  const variants = [
    { name: 'solid', flags: {} },
    { name: 'no-unpack', flags: { unpack: false } },
    { name: 'no-pdf', flags: { pdf: false } },
    { name: 'no-unpack-no-pdf', flags: { unpack: false, pdf: false } },
  ];
  const targets = ['P1', 'P2', 'P3', 'P4'].filter((id) => packages[id]?.files?.length);
  const rows = [];

  for (const id of targets) {
    const files = packages[id].files;
    const input = inputBytes(files);
    for (const v of variants) {
      const archive = join(archivesDir, `${id}-ablation-${v.name}.nzip`);
      if (existsSync(archive)) rmSync(archive);
      console.log(`\n=== E2 ${id} / ${v.name} ===`);
      const prune = createWithJson(archive, files, v.flags);
      const archiveBytes = existsSync(archive) ? statSync(archive).size : 0;
      const ver = verifyPrune(archive);
      const meta = countPruneItems(prune.json);
      const row = {
        id,
        variant: v.name,
        files: files.length,
        inputBytes: input,
        pruneBytes: archiveBytes,
        savingVsInput: input ? 1 - archiveBytes / input : null,
        createMs: Math.round(prune.ms),
        verifyMs: Math.round(ver.ms),
        ok: ver.ok && prune.json?.ok === true,
        matchMode: meta.matchMode,
        version: meta.version,
        flatePackBytes: meta.flatePackBytes,
        prunedItems: meta.prunedItems,
      };
      rows.push(row);
      console.log(
        `  ${fmtMb(archiveBytes)} MB  save ${pct(row.savingVsInput)}  ${elapsed(prune.ms)}  verify ${ver.ok ? 'ok' : 'FAIL'}`
      );
    }
  }

  writeFileSync(join(dir, 'results.json'), JSON.stringify({ rows }, null, 2) + '\n');
  return rows;
}

function runE3(packages) {
  const dir = join(outRoot, 'E3-per-type');
  mkdirSync(dir, { recursive: true });
  const rows = [];
  const types = packages.S1?.types ?? {};
  for (const [ext, files] of Object.entries(types)) {
    if (!files.length) continue;
    const input = inputBytes(files);
    const zstdPath = join(archivesDir, `S1-${ext}-zstd.nzip`);
    const prunePath = join(archivesDir, `S1-${ext}-prune.nzip`);
    for (const p of [zstdPath, prunePath]) if (existsSync(p)) rmSync(p);
    console.log(`\n=== E3 .${ext}: ${files.length} files, ${fmtMb(input)} MB ===`);
    const zstd = createZstd(zstdPath, files);
    const prune = createWithJson(prunePath, files);
    const archiveBytes = existsSync(prunePath) ? statSync(prunePath).size : 0;
    const ver = verifyPrune(prunePath);
    const meta = countPruneItems(prune.json);
    const row = {
      type: ext,
      files: files.length,
      inputBytes: input,
      zstdBytes: zstd.bytes,
      pruneBytes: archiveBytes,
      savingVsZstd: zstd.bytes ? (zstd.bytes - archiveBytes) / zstd.bytes : null,
      savingVsInput: input ? 1 - archiveBytes / input : null,
      createMs: Math.round(prune.ms),
      ok: ver.ok && prune.json?.ok === true,
      matchMode: meta.matchMode,
      prunedItems: meta.prunedItems,
      flatePackBytes: meta.flatePackBytes,
    };
    rows.push(row);
    console.log(`  prune ${fmtMb(archiveBytes)} vs zstd ${fmtMb(zstd.bytes)} (${pct(row.savingVsZstd)})`);
  }
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ rows }, null, 2) + '\n');
  return rows;
}

function writeMachine() {
  const cpu = cpus()[0]?.model ?? 'unknown';
  const machine = {
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    osRelease: process.env.OSTYPE ?? '',
    cpu,
    cpuCount: cpus().length,
    ramTotalGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
    ramFreeGb: Math.round((freemem() / 1024 ** 3) * 10) / 10,
    cliVersion: pkgJson.version,
    neozipPrune: pkgJson.dependencies?.['neozip-prune'] ?? pkgJson.dependencies?.['neozip-prune'],
    corpusRoot,
    neozipBin: neozip.join(' '),
  };
  writeFileSync(join(outRoot, 'MACHINE.json'), JSON.stringify(machine, null, 2) + '\n');
  return machine;
}

function mdTable(headers, rows) {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `| ${headers.map(() => ':--').join(' | ')} |`;
  const body = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
  return `${head}\n${sep}\n${body}\n`;
}

function writeTablesAndResults(machine, e1, e2, e3) {
  const m1 = mdTable(
    ['ID', 'Files', 'Input MB', 'ZIP MB', 'zstd MB', 'Prune MB', 'vs ZIP', 'vs zstd', 'ok'],
    e1
      .filter((r) => !r.skipped)
      .map((r) => [
        r.id,
        String(r.files),
        fmtMb(r.inputBytes),
        fmtMb(r.zipBytes),
        fmtMb(r.zstdBytes),
        fmtMb(r.pruneBytes),
        pct(r.savingVsZip),
        pct(r.savingVsZstd),
        r.ok ? 'yes' : 'NO',
      ])
  );

  const m2 = mdTable(
    ['ID', 'ZIP create', 'zstd create', 'Prune create', 'Verify', 'MB/s (prune)'],
    e1
      .filter((r) => !r.skipped)
      .map((r) => [
        r.id,
        elapsed(r.zipCreateMs),
        elapsed(r.zstdCreateMs),
        elapsed(r.pruneCreateMs),
        elapsed(r.verifyMs),
        r.pruneCreateMs
          ? (r.inputBytes / r.pruneCreateMs / 1e3).toFixed(2)
          : '—',
      ])
  );

  const a1 = mdTable(
    ['Package', 'Variant', 'Prune MB', 'vs input', 'Create', 'matchMode', 'ok'],
    e2.map((r) => [
      r.id,
      r.variant,
      fmtMb(r.pruneBytes),
      pct(r.savingVsInput),
      elapsed(r.createMs),
      r.matchMode == null ? '—' : `0x${Number(r.matchMode).toString(16).padStart(2, '0')}`,
      r.ok ? 'yes' : 'NO',
    ])
  );

  const t1 = mdTable(
    ['Type', 'N', 'Input MB', 'zstd MB', 'Prune MB', 'vs zstd', 'ok'],
    e3.map((r) => [
      `.${r.type}`,
      String(r.files),
      fmtMb(r.inputBytes),
      fmtMb(r.zstdBytes),
      fmtMb(r.pruneBytes),
      pct(r.savingVsZstd),
      r.ok ? 'yes' : 'NO',
    ])
  );

  const tables = `# Research prune tables (auto-generated)

Generated: ${machine.recordedAt}  
CLI: ${machine.cliVersion} · Node ${machine.node} · ${machine.cpu} · ${machine.ramTotalGb} GB RAM  
Corpus: \`${machine.corpusRoot}\`

## Table M1 — Size (E1)

${m1}

## Table M2 — Time (E1)

${m2}

## Table A1 — Ablation (E2)

${a1}

## Table T1 — Per-type capped (E3)

${t1}
`;
  writeFileSync(join(outRoot, 'TABLES.md'), tables);

  const primary = e1.filter((r) => r.role === 'primary' && !r.skipped);
  const best = [...primary].sort((a, b) => (b.savingVsZstd ?? -1) - (a.savingVsZstd ?? -1))[0];
  const worst = [...primary].sort((a, b) => (a.savingVsZstd ?? 1) - (b.savingVsZstd ?? 1))[0];
  const c1 = e1.find((r) => r.id === 'C1');
  const allOk = [...e1, ...e2, ...e3].filter((r) => r.ok !== undefined).every((r) => r.ok);

  const solidVsPart = {};
  for (const id of ['P1', 'P2', 'P3', 'P4']) {
    const solid = e2.find((r) => r.id === id && r.variant === 'solid');
    const part = e2.find((r) => r.id === id && r.variant === 'no-unpack');
    if (solid && part) {
      solidVsPart[id] = {
        solidMb: fmtMb(solid.pruneBytes),
        partMb: fmtMb(part.pruneBytes),
        solidSave: pct(solid.savingVsInput),
        partSave: pct(part.savingVsInput),
      };
    }
  }

  const results = `# NeoZip prune 1.0 — research results

**Status:** measured  
**CLI:** ${machine.cliVersion} (\`neozip-prune\` ${machine.neozipPrune})  
**Date:** ${machine.recordedAt.slice(0, 10)}  
**Machine:** ${machine.cpu}, ${machine.cpuCount} threads, ${machine.ramTotalGb} GB RAM, Node ${machine.node}, ${machine.platform}/${machine.arch}  
**Corpus:** \`${machine.corpusRoot}\` (capped packages)  
**Integrity:** ${allOk ? 'all reported archives verified OK' : 'SOME VERIFIES FAILED — see raw JSON'}

Raw data: \`E1-main/results.json\`, \`E2-ablation/results.json\`, \`E3-per-type/results.json\`, \`packages/\`, \`TABLES.md\`.

---

## Headline findings

| Package | Story | vs ZIP | vs zstd | Files | Input |
| :-- | :-- | --: | --: | --: | --: |
${primary
  .map(
    (r) =>
      `| **${r.id}** | ${r.story} | ${pct(r.savingVsZip)} | ${pct(r.savingVsZstd)} | ${r.files} | ${fmtMb(r.inputBytes)} MB |`
  )
  .join('\n')}
${
  c1
    ? `| **C1** (control) | ${c1.story} | ${pct(c1.savingVsZip)} | ${pct(c1.savingVsZstd)} | ${c1.files} | ${fmtMb(c1.inputBytes)} MB |`
    : ''
}

- Strongest same-origin package vs zstd: **${best?.id ?? '—'}** (${pct(best?.savingVsZstd)}).
- Weakest primary vs zstd: **${worst?.id ?? '—'}** (${pct(worst?.savingVsZstd)}).
${
  c1
    ? `- NapierOne control (C1) vs zstd **${pct(c1.savingVsZstd)}** — heterogeneous files; not a packaging claim.`
    : ''
}

Dickens EPUB was excluded beforehand (~4% prior prune saving; mostly Gutenberg license boilerplate).

---

## Table M1 — Archive size

${m1}

## Table M2 — Create / verify time

${m2}

## Table A1 — Ablation (unpack / PDF)

${a1}

Solid pack vs PART-only (\`--no-unpack\`) on same-origin sets:

${Object.entries(solidVsPart)
  .map(
    ([id, v]) =>
      `- **${id}**: solid ${v.solidMb} MB (${v.solidSave} vs input) vs PART ${v.partMb} MB (${v.partSave})`
  )
  .join('\n')}

## Table T1 — Per-type (capped zip-container)

${t1}

---

## Package definitions

| ID | Role | Files | Input | Story |
| :-- | :-- | --: | --: | :-- |
${['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'C1']
  .map((id) => {
    const r = e1.find((x) => x.id === id);
    if (!r || r.skipped) return `| ${id} | — | — | — | skipped |`;
    return `| ${id} | ${r.role} | ${r.files} | ${fmtMb(r.inputBytes)} MB | ${r.story} |`;
  })
  .join('\n')}

Manifests: \`packages/P*.json\` and \`packages/P*.manifest.csv\`.

---

## Methods (reproducible)

For each package file list:

\`\`\`bash
neozip --legacy -q out.zip $(jq -r '.files[]' packages/PID.json | sed "s|^|$NEOZIP_CORPUS_DIR/|")
neozip -q out-zstd.nzip …
neozip prune create --format json -q out-prune.nzip …
neozip prune verify --format json out-prune.nzip
\`\`\`

Ablation flags: defaults (solid / PDF on), \`--no-unpack\`, \`--no-pdf\`, both.

Re-run: \`pnpm bench:prune-research\` (or \`node scripts/research-prune-suite.mjs\`).

---

## Threats / notes

- Caps: Florida 24 chapters; BinaryEye 3 APKs; P6 = mass.gov + education.ohio.gov only; S1 ≤8 files / ≤5 MB per type.
- Template / synthetic sets (P1, P2) overestimate sharing vs messy real Word.
- C1 is appendix-only; do not market as typical business packaging.
- Timings include Node CLI startup (one process per command).
`;

  writeFileSync(join(outRoot, 'RESULTS.md'), results);
  writeFileSync(join(outRoot, 'E4-integrity', 'summary.json'), JSON.stringify({ allOk, checkedAt: machine.recordedAt }, null, 2) + '\n');
}

// --- main ---
rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });
mkdirSync(join(outRoot, 'E4-integrity'), { recursive: true });

const machine = writeMachine();
console.log('Machine:', machine.cpu, machine.node, `CLI ${machine.cliVersion}`);
console.log('Corpus:', corpusRoot);

const packages = buildPackages();
for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'C1']) {
  const p = packages[id];
  console.log(
    `package ${id}: ${p.files.length} files, ${fmtMb(inputBytes(p.files))} MB — ${p.story}`
  );
}
console.log(`S1 types: ${Object.keys(packages.S1.types).join(', ')}`);

const e1 = runE1(packages);
const e2 = runE2(packages);
const e3 = runE3(packages);
writeTablesAndResults(machine, e1, e2, e3);

console.log(`\nWrote ${join(outRoot, 'RESULTS.md')}`);
console.log(`Wrote ${join(outRoot, 'TABLES.md')}`);
const failed = [...e1, ...e2, ...e3].filter((r) => r.ok === false);
if (failed.length) {
  console.error(`\n${failed.length} failed rows`);
  process.exitCode = 1;
}
