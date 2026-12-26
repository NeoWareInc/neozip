#!/usr/bin/env node
/**
 * Full-corpus regression via the NeoZip CLI: `neozip prune create` + `verify`
 * against external sets in `~/NeoZipCorpus` (routed through `neozip-test-kit/core`).
 *
 *   pnpm test:corpus
 *   node scripts/prune-corpus.mjs [--out DIR]
 *   NEOZIP_CORPUS_DIR=/path node scripts/prune-corpus.mjs
 *   NEOZIP_BIN=neozip node scripts/prune-corpus.mjs
 *
 * Exits 2 when the external corpus sets are missing.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  externalCorpusRoot,
  externalSet,
  requireExternalSet,
  walkFiles,
} from 'neozip-test-kit/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outIdx = process.argv.indexOf('--out');
const outDir =
  outIdx > 0 && process.argv[outIdx + 1]
    ? resolve(process.argv[outIdx + 1])
    : join(tmpdir(), 'neozip-prune-corpus');

const distIndex = join(ROOT, 'dist', 'src', 'index.js');
if (!process.env.NEOZIP_BIN && !existsSync(distIndex)) {
  console.error('Built CLI not found at dist/src/index.js — run `pnpm --filter neozip-cli build` first.');
  process.exit(1);
}

const neozip = process.env.NEOZIP_BIN
  ? process.env.NEOZIP_BIN.split(' ')
  : [process.execPath, join(ROOT, 'bin', 'neozip')];

const corpusRoot = externalCorpusRoot();
const sbt = requireExternalSet('small-business-templates');
const mobileApps = externalSet('mobile-apps');

const sets = [
  {
    name: 'small-business-template-corpus',
    files: (sbt.subdirs ?? ['docx', 'xlsx', 'pptx', 'pdf', 'templates']).flatMap((sub) =>
      walkFiles(join(sbt.dir, sub)),
    ),
    minSaving: 0.6,
  },
  {
    name: 'mobile-app-binaryeye',
    files: mobileApps.present
      ? walkFiles(join(mobileApps.dir, 'apk'), ['.apk']).filter((f) =>
          basename(f).startsWith('de.markusfisch.android.binaryeye_'),
        )
      : [],
    minSaving: 0,
  },
];

function run(args) {
  const r = spawnSync(neozip[0], [...neozip.slice(1), ...args], {
    cwd: outDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  return r;
}

function formatElapsed(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(0).padStart(2, '0');
  return `${m}:${s}`;
}

rmSync(outDir, { recursive: true, force: true });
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
  console.log(`$ neozip prune create --format json ${archive} …`);

  const t0 = process.hrtime.bigint();
  const create = run(['prune', 'create', '--format', 'json', '-q', archive, ...set.files]);
  const createMs = Number(process.hrtime.bigint() - t0) / 1e6;
  if (create.status !== 0) {
    console.error(create.stderr || create.stdout);
    console.error(`  create FAIL (exit ${create.status}) after ${formatElapsed(createMs)}`);
    allOk = false;
    results.push({
      name: set.name,
      files: set.files.length,
      inputBytes: input,
      ok: false,
      createMs: Math.round(createMs),
    });
    continue;
  }
  let created;
  try {
    created = JSON.parse(create.stdout);
  } catch (err) {
    console.error(`  create JSON parse failed: ${err.message}\n${create.stdout.slice(0, 500)}`);
    allOk = false;
    continue;
  }
  if (created.ok !== true) {
    console.error(`  create ok:false ${JSON.stringify(created.error)}`);
    allOk = false;
    continue;
  }

  process.stdout.write('  verify…');
  const verify = run(['prune', 'verify', '--format', 'json', archive]);
  if (process.stdout.isTTY) process.stdout.write('\r\x1b[K');
  else process.stdout.write('\n');
  let verified = false;
  try {
    verified = JSON.parse(verify.stdout).ok === true && verify.status === 0;
  } catch {
    verified = false;
  }

  const archiveBytes = created.archiveSize ?? statSync(archive).size;
  const saving = 1 - archiveBytes / input;
  const ok = verified && saving + 1e-9 >= set.minSaving;
  allOk &&= ok;
  console.log(
    `  archive ${(archiveBytes / 1024 / 1024).toFixed(2)} MB  saving ${(saving * 100).toFixed(1)}%` +
      `  create ${(createMs / 1000).toFixed(2)} s  verify ${verified ? 'ok' : 'FAIL'}` +
      `  matchMode 0x${Number(created.manifest?.matchMode ?? 0).toString(16).padStart(2, '0')}` +
      (ok ? '' : `  (gate ${(set.minSaving * 100).toFixed(1)}%)`),
  );
  results.push({
    name: set.name,
    files: set.files.length,
    inputBytes: input,
    archiveBytes,
    saving,
    createMs: Math.round(createMs),
    verified,
    matchMode: created.manifest?.matchMode,
    version: created.manifest?.version,
    ok,
  });
}

writeFileSync(join(outDir, 'results.json'), JSON.stringify({ root: corpusRoot, results }, null, 2) + '\n');
console.log(`\nWrote ${join(outDir, 'results.json')}`);
if (!allOk) process.exitCode = 1;
