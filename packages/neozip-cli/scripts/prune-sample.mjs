#!/usr/bin/env node
/**
 * Demonstrates `neozip prune` end to end.
 *
 * Uses the first three Florida Laws 2025 chapters (Word-saved DOCX files in
 * `/test-corpus/office/cli-variants`), which share a theme, web settings and font
 * table, then runs every prune verb against them:
 *
 *   analyze -> create --dry-run -> create -> info -> verify -> extract
 *
 * A standard `neozip` archive of the same files is written for a size
 * comparison. Extracted files are byte-compared with the inputs. Exits non-zero on any
 * failed step or mismatch.
 *
 * Timestamp example (opt-in, needs `neozip connect`; talks to the Token Service):
 *
 *   pnpm prune:sample:timestamp       # adds: create -ts -> verify -> test -> upgrade
 *
 * Usage: pnpm prune:sample            (output in OS temp dir, or pass --out <dir>)
 *        NEOZIP_BIN="neozip" pnpm prune:sample   (use an installed binary)
 *        pnpm prune:sample -- --timestamp [--network base-sepolia]
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture } from 'neozip-test-kit/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outIdx = process.argv.indexOf('--out');
const OUT = outIdx > 0 && process.argv[outIdx + 1]
  ? resolve(process.argv[outIdx + 1])
  : join(tmpdir(), 'neozip-prune-sample');
const DOCS = join(OUT, 'docs');
const ARCHIVE = join(OUT, 'shared.nzip');
const RESTORED = join(OUT, 'restored');

const distIndex = join(ROOT, 'dist', 'src', 'index.js');
if (!process.env.NEOZIP_BIN && !existsSync(distIndex)) {
  console.error('Built CLI not found at dist/src/index.js — run `pnpm --filter neozip-cli build` first.');
  process.exit(1);
}

const neozip = process.env.NEOZIP_BIN
  ? process.env.NEOZIP_BIN.split(' ')
  : [process.execPath, join(ROOT, 'bin', 'neozip')];

/** First three Florida Laws 2025 chapters (Word-saved DOCX) in shared test-corpus. */
const FIXTURES = fixture('office/cli-variants');

function makeDocuments() {
  mkdirSync(DOCS, { recursive: true });
  const names = readdirSync(FIXTURES).filter((n) => n.endsWith('.docx')).sort().slice(0, 3);
  if (names.length < 3) throw new Error(`expected 3 .docx fixtures in ${FIXTURES}`);
  for (const name of names) copyFileSync(join(FIXTURES, name), join(DOCS, name));
}

function step(title, args, { json = false } = {}) {
  console.log(`\n=== ${title} ===`);
  console.log(`$ neozip ${args.join(' ')}`);
  const r = spawnSync(neozip[0], [...neozip.slice(1), ...args], { cwd: OUT, encoding: 'utf8' });
  if (r.error) throw r.error;
  if (json) {
    const parsed = JSON.parse(r.stdout);
    console.log(JSON.stringify(parsed, null, 2).split('\n').slice(0, 25).join('\n'));
    if (r.status !== 0 || parsed.ok !== true) fail(`${title} exited ${r.status}`, r);
    return parsed;
  }
  process.stdout.write(r.stdout);
  if (r.status !== 0) fail(`${title} exited ${r.status}`, r);
  return r.stdout;
}

function fail(message, r) {
  if (r?.stderr) process.stderr.write(r.stderr);
  console.error(`\nFAIL: ${message}`);
  process.exit(1);
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function listFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath ?? e.path, e.name)))
    .sort();
}

rmSync(OUT, { recursive: true, force: true });
makeDocuments();
const rel = (p) => relative(OUT, p);

step('1. analyze: which parts repeat across the documents', ['prune', 'analyze', rel(DOCS)]);
step('2. create --dry-run: same report, nothing written', ['prune', 'create', '--dry-run', rel(ARCHIVE), rel(DOCS)]);
const created = step(
  '3. create (agent style: --params / --json, --format json)',
  [
    'prune',
    'create',
    '--format',
    'json',
    '--params',
    JSON.stringify({ level: 9 }),
    '--json',
    JSON.stringify({ archive: rel(ARCHIVE), files: [rel(DOCS)] }),
  ],
  { json: true },
);
const plain = join(OUT, 'plain.nzip');
step('3b. for comparison: the same files in a standard NeoZip archive', [
  '-q',
  rel(plain),
  ...readdirSync(DOCS).sort().map((n) => rel(join(DOCS, n))),
]);
const plainSize = statSync(plain).size;
console.log(`  standard archive: ${plainSize} bytes; pruned archive: ${created.archiveSize} bytes`);

step('4. info: Pruned Data Table and per-entry restored parts', ['prune', 'info', rel(ARCHIVE)]);
step('5. verify: rebuild every file in memory and check it', ['prune', 'verify', rel(ARCHIVE)]);
step('6. extract via neozip extract (rebuilds method 0xD0)', ['extract', '-d', rel(RESTORED), rel(ARCHIVE)]);
const listed = step('6b. list methods (0xD0 documents, 0xD1 shared parts)', ['list', '--format', 'json', rel(ARCHIVE)], {
  json: true,
});
const methods = (listed.files || []).map((f) => String(f.method));
if (!methods.some((m) => m.startsWith('prune/'))) fail(`expected method 0xD0, got ${methods.join(', ')}`);
if (created.manifest?.version !== 3) fail(`expected manifest version 3, got ${created.manifest?.version}`);
if (Number(created.manifest?.matchMode) !== 4) fail(`expected matchMode 0x04, got ${created.manifest?.matchMode}`);
if (!methods.some((m) => m.startsWith('prune-item/')) && !created.manifest?.flatePack) {
  fail(`expected method 0xD1 or flatePack, got ${methods.join(', ')}`);
}

console.log('\n=== 7. compare restored files with the originals ===');
const originals = listFiles(DOCS);
const restoredDir = join(RESTORED, 'docs');
const restored = listFiles(restoredDir);
if (originals.join('\n') !== restored.join('\n')) fail(`file lists differ: ${originals} vs ${restored}`);
for (const name of originals) {
  const a = sha256(join(DOCS, name));
  const b = sha256(join(restoredDir, name));
  if (a !== b) fail(`${name} differs after restore`);
  console.log(`  identical  ${name}  sha256 ${a.slice(0, 16)}…`);
}

console.log(
  `\nsample: ${created.inputBytes} input bytes -> ${created.archiveSize} bytes pruned ` +
    `(standard NeoZip: ${plainSize} bytes), ${created.prunedItems} shared parts stored once; ` +
    `every restored file matches byte-for-byte. (output: ${OUT})`,
);

if (process.argv.includes('--timestamp')) {
  const netIdx = process.argv.indexOf('--network');
  const network = netIdx > 0 ? process.argv[netIdx + 1] : undefined;
  const netArgs = network ? ['-n', network] : [];
  const stamped = join(OUT, 'stamped.nzip');

  console.log('\n--- timestamp example (Token Service) ---');
  const ts = step(
    '8. create -ts: prune and submit the archive Merkle root to the Token Service',
    ['prune', 'create', '--format', 'json', '-ts', ...netArgs, rel(stamped), rel(DOCS)],
    { json: true },
  );
  if (ts.proof?.kind !== 'timestamp') fail(`expected a timestamp proof, got ${JSON.stringify(ts.proof)}`);

  const proof = step(
    '9. verify: pending proof must be bound to the rebuilt files',
    ['prune', 'verify', '--format', 'json', rel(stamped)],
    { json: true },
  );
  if (proof.proof?.kind !== 'submit' || !proof.proof.merkle?.match) {
    fail(`expected a pending TS-SUBMIT bound to the Merkle root, got ${JSON.stringify(proof.proof)}`);
  }
  if (proof.proof.merkle.root !== ts.proof.merkleRoot) fail('verify root differs from the root that was submitted');
  step('10. test (unzip -t style) also reports the Token Service proof', ['test', rel(stamped)]);

  console.log('\n=== 11. upgrade ===');
  console.log(`$ neozip upgrade ${stamped}   # once the batch is confirmed on-chain; writes stamped-upgrade.nzip`);
  console.log(`  Merkle root ${ts.proof.merkleRoot}`);
  console.log('  then: neozip prune verify --online stamped-upgrade.nzip');
}
