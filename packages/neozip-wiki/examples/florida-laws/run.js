#!/usr/bin/env node
/**
 * Mixed-input neozip-wiki example: three Florida session-law PDFs, two
 * markdown notes, two page images and one unknown data file.
 *
 * - Markdown is stored as-is and searched directly.
 * - PDFs are parsed with LiteParse when `@llamaindex/liteparse` is installed
 *   (the parse is stored, the PDF itself is replaced by its origin URL from
 *   `laws/.zipwiki-origins.json`). Without LiteParse they are plain files.
 * - Images and `chapters.dat` are stored but not indexed.
 *
 * Builds the package twice: with the parser (when available) and with
 * `--no-parser`, and checks both.
 *
 *   pnpm example:florida-laws
 *   node examples/florida-laws/run.js [out-dir]   (default examples/florida-laws/out)
 */
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const here = __dirname;
const root = path.resolve(here, '../..');
const bin = path.join(root, 'dist/cli/index.js');
const inputs = path.join(here, 'inputs');
const outDir = path.resolve(process.argv[2] || path.join(here, 'out'));

const PDFS = ['laws/Ch_2025-103.pdf', 'laws/Ch_2025-117.pdf', 'laws/Ch_2025-226.pdf'];
const NOTES = ['notes/session-overview.md', 'notes/utilities-briefing.md'];
const UNINDEXED = ['images/Ch_2025-117-page1.png', 'images/Ch_2025-226-page1.jpg', 'data/chapters.dat'];

function run(args, { show = true } = {}) {
  console.log(`\n$ neozip-wiki ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
  const r = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
  if (show && r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) fail(`neozip-wiki ${args[0]} exited ${r.status}`);
  return r.stdout;
}

function fail(message) {
  console.error(`\nFAIL: ${message}`);
  process.exit(1);
}

function check(ok, message) {
  if (!ok) fail(message);
}

function liteParseInstalled() {
  try {
    require.resolve('@llamaindex/liteparse', { paths: [root] });
    return true;
  } catch {
    return false;
  }
}

function entryNames(pkg) {
  return JSON.parse(run(['list', pkg, '--json'], { show: false })).entries.map((e) => e.name);
}

function searchPaths(pkg, query) {
  return JSON.parse(run(['search', pkg, query, '--json'], { show: false })).hits.map((h) => h.path);
}

function checkCommon(pkg, names) {
  for (const note of NOTES) {
    check(names.includes(note), `${note} missing`);
    check(!names.includes(`wiki/parsed/${note}.md`), `${note} was parsed`);
  }
  for (const file of UNINDEXED) {
    check(names.includes(file), `${file} missing`);
    check(!names.includes(`wiki/parsed/${file}.md`), `${file} has a parse`);
    const card = `wiki/okf/${path.basename(file).replace(/\.[^.]+$/, '')}.md`;
    check(!names.includes(card), `${file} has an OKF card`);
  }
  check(searchPaths(pkg, 'septic conversion grant').includes('notes/utilities-briefing.md'), 'markdown not searchable');
  check(searchPaths(pkg, 'bellwether').length === 0, 'unknown file type was indexed');
  const forbidden = ['wiki/search.json', 'wiki/okf/log.md', 'wiki/okf/topics/pdf.md'].filter((p) => names.includes(p));
  check(forbidden.length === 0, `package contains ${forbidden.join(', ')}`);
}

if (!fs.existsSync(bin)) fail('dist/cli/index.js is missing; run pnpm build first.');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const parsed = liteParseInstalled();
console.log(`LiteParse ${parsed ? 'installed: PDFs are parsed' : 'not installed: PDFs are plain files'}.`);

const pkg = path.join(outDir, 'florida-laws.zipwiki');
run(['create', pkg, inputs, '--title', 'Florida session laws 2025 (sample)']);
run(['open', pkg]);
run(['search', pkg, 'automatic restrictions ammunition']);
run(['search', pkg, 'bellwether']);
if (parsed) {
  run(['query', pkg, 'May a municipality use utility revenue for sewer laterals?']);
  run(['origin', pkg, 'laws/Ch_2025-117.pdf', '--link']);
}
run(['verify', pkg]);

const names = entryNames(pkg);
checkCommon(pkg, names);
for (const pdf of PDFS) {
  if (parsed) {
    check(names.includes(`wiki/parsed/${pdf}.md`), `${pdf} was not parsed`);
    check(!names.includes(pdf), `${pdf} original was kept`);
  } else {
    check(names.includes(pdf), `${pdf} missing`);
  }
}
const hitsLaw = (p) => searchPaths(p, 'automatic restrictions ammunition').some((h) => h.includes('Ch_2025-103'));
check(hitsLaw(pkg) === parsed, 'PDF search result does not match parser availability');

const plain = path.join(outDir, 'florida-laws-plain.zipwiki');
run(['create', plain, inputs, '--no-parser', '-q']);
const plainNames = entryNames(plain);
checkCommon(plain, plainNames);
for (const pdf of PDFS) {
  check(plainNames.includes(pdf), `${pdf} missing from --no-parser package`);
  check(!plainNames.includes(`wiki/parsed/${pdf}.md`), `${pdf} parsed despite --no-parser`);
}
check(!hitsLaw(plain), 'unparsed PDF was searchable');

const extractDir = path.join(outDir, 'extract-plain');
run(['extract', plain, extractDir], { show: false });
for (const file of [...PDFS, ...NOTES, ...UNINDEXED]) {
  const a = fs.readFileSync(path.join(inputs, file));
  const b = fs.readFileSync(path.join(extractDir, file));
  check(a.equals(b), `${file} does not extract byte-identical`);
}

console.log(
  `\nPASS: ${path.relative(process.cwd(), pkg)} (${fs.statSync(pkg).size} bytes, PDFs ${parsed ? 'parsed' : 'stored'}) ` +
    `and ${path.relative(process.cwd(), plain)} (${fs.statSync(plain).size} bytes, PDFs stored, extracts byte-identical).`,
);
