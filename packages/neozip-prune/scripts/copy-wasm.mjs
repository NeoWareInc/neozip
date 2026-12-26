#!/usr/bin/env node
/**
 * Copy preflate.wasm (+ wasm-pack JS glue) into dist/flate/.
 * Prefers committed assets/; falls back to native/preflate-wasm/pkg after a local
 * `pnpm run build:preflate`. Publish check requires the wasm binary.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const distFlate = join(root, 'dist', 'flate');
mkdirSync(distFlate, { recursive: true });

function copyJsStripped(src, dest) {
  // check-publish rejects doc comments in dist JS; wasm-bindgen emits them.
  const text = readFileSync(src, 'utf8').replace(/^\s*\/\*\*[\s\S]*?\*\/\s*/gm, '');
  writeFileSync(dest, text);
}

function firstExisting(paths) {
  return paths.map((p) => join(root, p)).find((p) => existsSync(p));
}

const wasmSrc = firstExisting([
  'assets/preflate.wasm',
  'native/preflate-wasm/pkg/neozip_preflate_wasm_bg.wasm',
]);
const glueSrc = firstExisting([
  'assets/neozip_preflate_wasm.js',
  'native/preflate-wasm/pkg/neozip_preflate_wasm.js',
]);
const licenseFiles = [
  'PREFLATE_WASM_LICENSE.txt',
  'PREFLATE_LICENSE-APACHE-2.0.txt',
  'PREFLATE_NOTICE.md',
];

if (wasmSrc) {
  cpSync(wasmSrc, join(distFlate, 'preflate.wasm'));
  console.log(`copy-wasm: ${wasmSrc.replace(root + '/', '')} -> dist/flate/preflate.wasm`);
}
if (glueSrc) {
  copyJsStripped(glueSrc, join(distFlate, 'neozip_preflate_wasm.js'));
  console.log(`copy-wasm: ${glueSrc.replace(root + '/', '')} -> dist/flate/neozip_preflate_wasm.js`);
}
for (const name of licenseFiles) {
  cpSync(join(root, 'assets', name), join(distFlate, name));
  console.log(`copy-wasm: assets/${name} -> dist/flate/${name}`);
}
if (!wasmSrc) {
  console.warn(
    'copy-wasm: no preflate.wasm found (run pnpm run build:preflate). zlib-exact still works.'
  );
}
if (!glueSrc) {
  console.warn(
    'copy-wasm: no neozip_preflate_wasm.js found (run pnpm run build:preflate or restore assets/).'
  );
}
