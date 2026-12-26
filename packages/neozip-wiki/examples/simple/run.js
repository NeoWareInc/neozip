#!/usr/bin/env node
/**
 * Simple neozip-wiki example: build a .zipwiki from three small files with
 * the rules OKF, then open, search, query, read, verify and extract it, and
 * check the extracted files against the inputs byte for byte.
 *
 *   pnpm example
 *   node examples/simple/run.js [out-dir]   (default examples/simple/out)
 */
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const here = __dirname;
const bin = path.resolve(here, '../../dist/cli/index.js');
const inputs = path.join(here, 'inputs');
const outDir = path.resolve(process.argv[2] || path.join(here, 'out'));
const pkg = path.join(outDir, 'simple.zipwiki');
const extractDir = path.join(outDir, 'extract');

function run(args, { show = true } = {}) {
  console.log(`\n$ neozip-wiki ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
  const r = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
  if (show && r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) {
    console.error(`FAIL: neozip-wiki ${args[0]} exited ${r.status}`);
    process.exit(1);
  }
  return r.stdout;
}

if (!fs.existsSync(bin)) {
  console.error('FAIL: dist/cli/index.js is missing; run pnpm build first.');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

run(['create', pkg, inputs, '--title', 'Main Street warehouse']);
run(['open', pkg]);
run(['search', pkg, 'termination notice']);
run(['query', pkg, 'Who maintains the roof?']);
run(['read', pkg, '--okf', 'lease']);
run(['read', pkg, '--entry', 'inspection.txt']);
run(['verify', pkg]);
run(['extract', pkg, extractDir]);

const files = fs.readdirSync(inputs).sort();
const mismatched = files.filter((name) => {
  const extracted = path.join(extractDir, name);
  return !fs.existsSync(extracted) || !fs.readFileSync(extracted).equals(fs.readFileSync(path.join(inputs, name)));
});
if (mismatched.length > 0) {
  console.error(`\nFAIL: extracted files differ from inputs: ${mismatched.join(', ')}`);
  process.exit(1);
}

const forbidden = ['wiki/search.json', 'wiki/okf/log.md', 'wiki/okf/topics/pdf.md'];
const listed = JSON.parse(run(['list', pkg, '--json'], { show: false })).entries.map((e) => e.name);
const present = forbidden.filter((p) => listed.includes(p));
if (present.length > 0) {
  console.error(`\nFAIL: package contains ${present.join(', ')}`);
  process.exit(1);
}

const size = fs.statSync(pkg).size;
console.log(`\nPASS: ${path.relative(process.cwd(), pkg)} (${size} bytes, ${files.length} documents) extracts byte-identical to the inputs.`);
