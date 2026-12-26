#!/usr/bin/env node
// Shared test data: verify the committed corpus (test-corpus/) and manage the
// external corpus (NEOZIP_CORPUS_DIR, default ~/NeoZipCorpus).
//
//   node scripts/test-corpus.mjs verify                 committed files match test-corpus/MANIFEST.json
//   node scripts/test-corpus.mjs verify --external [set…] external files match external/MANIFEST.json
//   node scripts/test-corpus.mjs list                   external sets, presence and licence
//   node scripts/test-corpus.mjs fetch [set…]           download fetchable external sets
//   node scripts/test-corpus.mjs snapshot [--external [set…]]  rewrite hashes from disk (maintainers)

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import {
  corpusDir,
  externalCorpusRoot,
  loadExternalManifest,
  setFilesOnDisk,
  walkFiles,
} from '../packages/neozip-test-kit/src/core.mjs';

const COMMITTED_MANIFEST = join(corpusDir(), 'MANIFEST.json');
const EXTERNAL_MANIFEST = join(corpusDir(), 'external', 'MANIFEST.json');
const NOT_DATA = new Set(['MANIFEST.json', 'LICENSES.md', 'README.md']);

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const hashFile = (p) => sha256(readFileSync(p));
const posix = (p) => p.split(sep).join('/');
const setDigest = (files) =>
  sha256(Object.entries(files).map(([p, h]) => `${h}  ${p}\n`).join(''));
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');

function committedFiles() {
  return walkFiles(corpusDir())
    .map((f) => posix(relative(corpusDir(), f)))
    .filter((r) => !r.startsWith('external/') && !NOT_DATA.has(r));
}

function verifyCommitted() {
  const m = JSON.parse(readFileSync(COMMITTED_MANIFEST, 'utf8'));
  const problems = [];
  const onDisk = new Set(committedFiles());
  for (const [rel, want] of Object.entries(m.files)) {
    const p = join(corpusDir(), rel);
    if (!onDisk.has(rel)) problems.push(`missing   ${rel}`);
    else if (hashFile(p) !== want.sha256) problems.push(`changed   ${rel}`);
    onDisk.delete(rel);
  }
  for (const rel of onDisk) problems.push(`unlisted  ${rel}`);
  for (const rel of Object.keys(m.files)) {
    const set = rel.split('/')[0];
    if (!m.sets[set]) problems.push(`no set    ${rel} (add "${set}" to sets)`);
  }
  if (problems.length) {
    console.error(`test-corpus/MANIFEST.json does not match test-corpus/:\n  ${problems.join('\n  ')}`);
    console.error('If the change is intended: node scripts/test-corpus.mjs snapshot, and update LICENSES.md.');
    process.exit(1);
  }
  console.log(`test-corpus: ${Object.keys(m.files).length} files verified`);
}

function snapshotCommitted() {
  const m = existsSync(COMMITTED_MANIFEST)
    ? JSON.parse(readFileSync(COMMITTED_MANIFEST, 'utf8'))
    : { version: 1, sets: {}, files: {} };
  m.files = {};
  for (const rel of committedFiles()) {
    const p = join(corpusDir(), rel);
    m.files[rel] = { sha256: hashFile(p), size: statSync(p).size };
    const set = rel.split('/')[0];
    m.sets[set] ??= { description: 'TODO', source: 'TODO', license: 'TODO', usedBy: [] };
  }
  writeJson(COMMITTED_MANIFEST, m);
  console.log(`wrote ${relative(process.cwd(), COMMITTED_MANIFEST)} (${Object.keys(m.files).length} files)`);
}

function pickSets(m, names) {
  const all = Object.keys(m.sets);
  for (const n of names) if (!m.sets[n]) throw new Error(`unknown set ${n} (known: ${all.join(', ')})`);
  return names.length ? names : all;
}

function snapshotExternal(names) {
  const m = loadExternalManifest();
  for (const name of pickSets(m, names)) {
    const info = m.sets[name];
    const base = join(externalCorpusRoot(), info.path);
    const files = setFilesOnDisk(info);
    if (!files.length) {
      console.warn(`skip ${name}: nothing at ${base}`);
      continue;
    }
    info.files = {};
    let bytes = 0;
    for (const f of files) {
      info.files[posix(relative(base, f))] = hashFile(f);
      bytes += statSync(f).size;
    }
    info.fileCount = files.length;
    info.bytes = bytes;
    info.sha256 = setDigest(info.files);
    console.log(`${name}: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB`);
  }
  writeJson(EXTERNAL_MANIFEST, m);
}

function verifyExternal(names, { strict }) {
  const m = loadExternalManifest();
  let failed = false;
  for (const name of pickSets(m, names)) {
    const info = m.sets[name];
    const base = join(externalCorpusRoot(), info.path);
    const want = info.files ?? {};
    if (!existsSync(base)) {
      console.log(`missing  ${name}`);
      if (strict) failed = true;
      continue;
    }
    const bad = [];
    for (const [rel, h] of Object.entries(want)) {
      const p = join(base, rel);
      if (!existsSync(p)) bad.push(`missing ${rel}`);
      else if (hashFile(p) !== h) bad.push(`changed ${rel}`);
    }
    if (bad.length) {
      failed = true;
      console.log(`FAIL     ${name}: ${bad.length} problem(s)\n  ${bad.slice(0, 10).join('\n  ')}`);
    } else console.log(`ok       ${name} (${Object.keys(want).length} files)`);
  }
  if (failed) process.exit(1);
}

function list() {
  const m = loadExternalManifest();
  console.log(`External corpus root: ${externalCorpusRoot()}  (NEOZIP_CORPUS_DIR)\n`);
  const rows = Object.entries(m.sets).map(([name, info]) => {
    const have = setFilesOnDisk(info).length;
    return [
      name,
      have ? `${have}/${info.fileCount ?? '?'}` : 'missing',
      info.fetchable ? 'fetchable' : 'local only',
      info.license ?? '',
    ];
  });
  const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i].length)));
  for (const r of rows) console.log(`${r[0].padEnd(w[0])}  ${r[1].padEnd(w[1])}  ${r[2].padEnd(w[2])}  ${r[3]}`);
}

async function fetchSets(names) {
  const m = loadExternalManifest();
  const chosen = names.length ? pickSets(m, names) : Object.keys(m.sets).filter((n) => m.sets[n].fetchable);
  let failed = false;
  for (const name of chosen) {
    const info = m.sets[name];
    if (!info.fetchable || !info.fetch) {
      console.log(`skip     ${name}: not fetchable (${info.license ?? 'no licence recorded'})`);
      continue;
    }
    const base = join(externalCorpusRoot(), info.path);
    const re = new RegExp(info.fetch.nameRegex);
    const todo = Object.entries(info.files ?? {}).filter(([rel, h]) => {
      const p = join(base, rel);
      return !existsSync(p) || hashFile(p) !== h;
    });
    let done = 0;
    const worker = async () => {
      for (;;) {
        const next = todo.shift();
        if (!next) return;
        const [rel, h] = next;
        const match = re.exec(basename(rel));
        if (!match) throw new Error(`${name}: ${rel} does not match ${info.fetch.nameRegex}`);
        const url = info.fetch.urlTemplate.replace(/\{(\w+)\}/g, (_, k) => {
          const v = match.groups?.[k];
          if (v === undefined) throw new Error(`${name}: no capture group "${k}"`);
          return k === 'n' ? String(Number(v)) : v;
        });
        const res = await fetch(url);
        const buf = Buffer.from(await res.arrayBuffer());
        if (!res.ok || sha256(buf) !== h) {
          failed = true;
          console.error(`  ${rel}: ${res.ok ? 'sha256 mismatch' : `HTTP ${res.status}`} from ${url}`);
          continue;
        }
        mkdirSync(dirname(join(base, rel)), { recursive: true });
        writeFileSync(join(base, rel), buf);
        done++;
      }
    };
    const total = todo.length;
    await Promise.all(Array.from({ length: 4 }, worker));
    console.log(`${failed ? 'partial ' : 'ok      '} ${name}: fetched ${done}/${total} missing file(s)`);
  }
  if (failed) process.exit(1);
}

const [cmd = 'verify', ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--')));
const names = rest.filter((a) => !a.startsWith('--'));

switch (cmd) {
  case 'verify':
    if (flags.has('--external')) verifyExternal(names, { strict: flags.has('--strict') });
    else verifyCommitted();
    break;
  case 'snapshot':
    if (flags.has('--external')) snapshotExternal(names);
    else snapshotCommitted();
    break;
  case 'list':
    list();
    break;
  case 'fetch':
    await fetchSets(names);
    break;
  default:
    console.error(`unknown command ${cmd}; see the header of scripts/test-corpus.mjs`);
    process.exit(64);
}
