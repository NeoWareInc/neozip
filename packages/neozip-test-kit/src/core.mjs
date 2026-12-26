// Plain-JS core of the test kit, importable from .mjs scripts as well as tests.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

let root;

export function repoRoot() {
  if (root) return root;
  let dir = resolve(process.cwd());
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return (root = dir);
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`No pnpm-workspace.yaml above ${process.cwd()}`);
    dir = parent;
  }
}

export function packageDir(name) {
  return join(repoRoot(), 'packages', name);
}

export function corpusDir() {
  return join(repoRoot(), 'test-corpus');
}

export function fixture(rel) {
  const p = join(corpusDir(), rel);
  if (!existsSync(p)) throw new Error(`Missing fixture test-corpus/${rel}`);
  return p;
}

export function externalCorpusRoot() {
  return process.env.NEOZIP_CORPUS_DIR || join(homedir(), 'NeoZipCorpus');
}

let manifest;
export function loadExternalManifest() {
  manifest ??= JSON.parse(readFileSync(join(corpusDir(), 'external', 'MANIFEST.json'), 'utf8'));
  return manifest;
}

export function externalSetNames() {
  return Object.keys(loadExternalManifest().sets);
}

export function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walkFiles(p));
    else if (st.isFile()) out.push(p);
  }
  return out;
}

/** Files of a set on disk, relative-path sorted, filtered by `subdirs` and `extensions`. */
export function setFilesOnDisk(info) {
  const base = join(externalCorpusRoot(), info.path);
  const dirs = info.subdirs?.length ? info.subdirs.map((s) => join(base, s)) : [base];
  const exts = info.extensions?.map((e) => e.toLowerCase());
  return dirs
    .flatMap((d) => walkFiles(d))
    .filter((f) => !exts || exts.some((e) => f.toLowerCase().endsWith(e)));
}

export function externalSet(name) {
  const info = loadExternalManifest().sets[name];
  if (!info) throw new Error(`Unknown external corpus set "${name}" (see test-corpus/external/MANIFEST.json)`);
  const dir = join(externalCorpusRoot(), info.path);
  const files = setFilesOnDisk(info);
  return { name, info, dir, available: files.length > 0, files, sample: (n) => files.slice(0, n) };
}

/** Like `externalSet`, but exits the process with code 2 and a hint when the set is missing. */
export function requireExternalSet(name) {
  const set = externalSet(name);
  if (!set.available) {
    console.error(`Corpus set "${name}" not found at ${set.dir}. Set NEOZIP_CORPUS_DIR or run: pnpm corpus:list`);
    process.exit(2);
  }
  return set;
}
