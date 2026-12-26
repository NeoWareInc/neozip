#!/usr/bin/env node
/**
 * Build Apache-2.0 preflate WASM (zthaw-preflate / preflate-rs) into
 * assets/preflate.wasm and copy to dist/flate/preflate.wasm when dist exists.
 *
 * Upstream: https://github.com/microsoft/preflate-rs (Apache-2.0)
 * Dependency: zthaw-preflate 0.7.6 (LGPL-free fork; Rust lib name `preflate_rs`)
 *
 * Requires: rustc, cargo, wasm-pack (or wasm32-unknown-unknown + wasm-bindgen-cli).
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const crateDir = join(root, 'native', 'preflate-wasm');
const assetsDir = join(root, 'assets');
const outWasm = join(assetsDir, 'preflate.wasm');
const pkgDir = join(crateDir, 'pkg');

function run(cmd, args, cwd) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: false });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

mkdirSync(assetsDir, { recursive: true });

const hasWasmPack = spawnSync('wasm-pack', ['--version'], { encoding: 'utf8' }).status === 0;
if (!hasWasmPack) {
  console.error('build-preflate-wasm: wasm-pack is required (cargo install wasm-pack)');
  process.exit(1);
}

run(
  'wasm-pack',
  ['build', '--target', 'web', '--release', '--out-dir', 'pkg'],
  crateDir
);

const candidates = [
  join(pkgDir, 'neozip_preflate_wasm_bg.wasm'),
  join(pkgDir, 'neozip_preflate_wasm.wasm'),
];
const built = candidates.find((p) => existsSync(p));
if (!built) {
  console.error('build-preflate-wasm: wasm binary not found in pkg/');
  process.exit(1);
}
cpSync(built, outWasm);
writeFileSync(
  join(assetsDir, 'PREFLATE_WASM_LICENSE.txt'),
  [
    'neozip-prune ships a WebAssembly build of DEFLATE reconstruction.',
    '',
    'Upstream: microsoft/preflate-rs (https://github.com/microsoft/preflate-rs)',
    'Crate used: zthaw-preflate 0.7.6 (Apache-2.0, LGPL-free fork of preflate-rs 0.7.6)',
    'License: Apache License 2.0 (full text: PREFLATE_LICENSE-APACHE-2.0.txt)',
    'Upstream changes and attribution: PREFLATE_NOTICE.md',
    '',
    'Rebuild with: node scripts/build-preflate-wasm.mjs',
    '',
  ].join('\n')
);

const distFlate = join(root, 'dist', 'flate');
if (existsSync(join(root, 'dist'))) {
  mkdirSync(distFlate, { recursive: true });
  cpSync(outWasm, join(distFlate, 'preflate.wasm'));
}

const size = readFileSync(outWasm).length;
console.log(`build-preflate-wasm: wrote ${outWasm} (${size} bytes)`);
