#!/usr/bin/env node
/**
 * Break down PDF stream sizes by prune classifier type for a file or directory.
 *
 *   pnpm bench:pdf-sections
 *   node scripts/pdf-sections.mjs [/path/to/2025-pdf-or-file.pdf] [--out DIR]
 */

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { externalSet, requireExternalSet } from 'neozip-test-kit/core';

const require = createRequire(import.meta.url);
const pruneRoot = dirname(require.resolve('neozip-prune/package.json'));
const { scanPdfLayoutFromFile } = require(join(pruneRoot, 'dist/pdf/scan.js'));

const rawArgs = process.argv.slice(2).filter((a) => a !== '--');
let outDir = join(tmpdir(), 'neozip-pdf-sections');
let explicitTarget = null;

for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (a === '--out' && rawArgs[i + 1]) outDir = resolve(rawArgs[++i]);
  else if (a.startsWith('--out=')) outDir = resolve(a.slice('--out='.length));
  else if (!a.startsWith('-') && !explicitTarget) explicitTarget = resolve(a);
}

function resolvePdfTarget() {
  if (explicitTarget) return explicitTarget;
  const ext = externalSet('florida-laws-2025-pdf');
  if (ext.present) return ext.dir;
  const legacyHome = join(homedir(), 'Documents', 'Florida-Laws', '2025-pdf');
  if (existsSync(legacyHome)) return legacyHome;
  return requireExternalSet('florida-laws-2025-pdf').dir;
}

const target = resolvePdfTarget();

if (!existsSync(target)) {
  console.error(`missing ${target}`);
  process.exit(1);
}

const files = statSync(target).isDirectory()
  ? readdirSync(target)
      .filter((n) => n.toLowerCase().endsWith('.pdf') && !n.startsWith('.'))
      .sort()
      .map((n) => join(target, n))
  : [target];

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
const pct = (n, d) => (d > 0 ? `${((100 * n) / d).toFixed(1)}%` : '-');

/** @type {Record<string, { count: number, bytes: number }>} */
const typeTotals = {};
const fontByCrc = new Map();
let totalFile = 0;
let totalPart = 0;

const perFile = [];
for (const path of files) {
  const layout = scanPdfLayoutFromFile(path);
  totalFile += layout.fileSize;
  /** @type {Record<string, { count: number, bytes: number }>} */
  const byType = {};
  let partBytes = 0;
  for (const p of layout.parts) {
    const size = p.dataEnd - p.dataStart;
    partBytes += size;
    totalPart += size;
    byType[p.type] ??= { count: 0, bytes: 0 };
    byType[p.type].count++;
    byType[p.type].bytes += size;
    typeTotals[p.type] ??= { count: 0, bytes: 0 };
    typeTotals[p.type].count++;
    typeTotals[p.type].bytes += size;
    if (p.type === 'font') {
      const e = fontByCrc.get(p.crc32) ?? { size, refs: 0 };
      e.refs++;
      fontByCrc.set(p.crc32, e);
    }
  }
  perFile.push({
    name: path.split('/').pop(),
    fileSize: layout.fileSize,
    streams: layout.streams,
    parts: layout.parts.length,
    byType,
    nonStream: layout.fileSize - partBytes,
  });
}

const fonts = [...fontByCrc.values()];
const shared = fonts.filter((f) => f.refs > 1);
const singletons = fonts.filter((f) => f.refs === 1);

console.log(`PDF sections: ${files.length} file(s), ${mb(totalFile)} total\n`);
console.log('Corpus stream bytes by type (sum across files, not deduped):');
for (const [t, v] of Object.entries(typeTotals).sort((a, b) => b.bytes - a.bytes)) {
  console.log(
    `  ${t.padEnd(10)} ${String(v.count).padStart(5)} streams  ${mb(v.bytes).padStart(8)}  (${pct(v.bytes, totalFile)})`,
  );
}
console.log(
  `  ${'non-stream'.padEnd(10)}      —  ${mb(totalFile - totalPart).padStart(8)}  (${pct(totalFile - totalPart, totalFile)})  dicts/xref/trailer/<256B streams`,
);

console.log('\nFont programs (CRC of stored stream body):');
console.log(`  unique programs:     ${fonts.length} (${mb(fonts.reduce((n, f) => n + f.size, 0))})`);
console.log(
  `  shared (>1 file):    ${shared.length} (${mb(shared.reduce((n, f) => n + f.size, 0))} store-once; ${mb(shared.reduce((n, f) => n + f.size * f.refs, 0))} raw)`,
);
console.log(
  `  singleton (1 file):  ${singletons.length} (${mb(singletons.reduce((n, f) => n + f.size, 0))}) — typically subsetted per chapter`,
);

console.log('\nSample files:');
for (const f of perFile.slice(0, 5)) {
  console.log(`\n${f.name}  ${kb(f.fileSize)}  streams=${f.streams} parts=${f.parts}`);
  for (const [t, v] of Object.entries(f.byType).sort((a, b) => b[1].bytes - a[1].bytes)) {
    console.log(
      `  ${t.padEnd(10)} ${String(v.count).padStart(3)}  ${kb(v.bytes).padStart(9)}  (${pct(v.bytes, f.fileSize)})`,
    );
  }
  console.log(`  ${'non-stream'.padEnd(10)}  —  ${kb(f.nonStream).padStart(9)}  (${pct(f.nonStream, f.fileSize)})`);
}

mkdirSync(outDir, { recursive: true });
const jsonPath = join(outDir, 'pdf-sections.json');
const mdPath = join(outDir, 'pdf-sections.md');

const md = [];
md.push('# Florida Laws PDF — stream section sizes');
md.push('');
md.push(`Generated: **${new Date().toISOString()}**`);
md.push(`Source: \`${target}\` (${files.length} files, ${mb(totalFile)})`);
md.push('');
md.push('## Corpus totals');
md.push('');
md.push('| Section | Streams | Bytes | % of corpus |');
md.push('| --- | ---: | ---: | ---: |');
for (const [t, v] of Object.entries(typeTotals).sort((a, b) => b.bytes - a.bytes)) {
  md.push(`| ${t} | ${v.count} | ${mb(v.bytes)} | ${pct(v.bytes, totalFile)} |`);
}
md.push(
  `| non-stream (dicts/xref/trailer/small) | — | ${mb(totalFile - totalPart)} | ${pct(totalFile - totalPart, totalFile)} |`,
);
md.push('');
md.push('## Fonts');
md.push('');
md.push(
  'PDFs **do** embed fonts (Type1C programs). Prune already classifies them as `font` and shares exact stream matches.',
);
md.push('');
md.push('| | Count | Bytes |');
md.push('| --- | ---: | ---: |');
md.push(`| Unique font programs | ${fonts.length} | ${mb(fonts.reduce((n, f) => n + f.size, 0))} |`);
md.push(
  `| Shared across files | ${shared.length} | ${mb(shared.reduce((n, f) => n + f.size, 0))} store / ${mb(shared.reduce((n, f) => n + f.size * f.refs, 0))} raw |`,
);
md.push(
  `| Singleton (subsetted) | ${singletons.length} | ${mb(singletons.reduce((n, f) => n + f.size, 0))} |`,
);
md.push('');
md.push('## Sample files');
md.push('');
for (const f of perFile.slice(0, 8)) {
  md.push(`### ${f.name} (${kb(f.fileSize)})`);
  md.push('');
  md.push('| Section | Streams | Size | % |');
  md.push('| --- | ---: | ---: | ---: |');
  for (const [t, v] of Object.entries(f.byType).sort((a, b) => b[1].bytes - a[1].bytes)) {
    md.push(`| ${t} | ${v.count} | ${kb(v.bytes)} | ${pct(v.bytes, f.fileSize)} |`);
  }
  md.push(`| non-stream | — | ${kb(f.nonStream)} | ${pct(f.nonStream, f.fileSize)} |`);
  md.push('');
}

writeFileSync(
  jsonPath,
  JSON.stringify(
    {
      target,
      files: files.length,
      totalFile,
      typeTotals,
      fonts: { unique: fonts.length, shared: shared.length, singletons: singletons.length },
      perFile,
    },
    null,
    2,
  ) + '\n',
);
writeFileSync(mdPath, md.join('\n') + '\n');
console.log(`\nWrote ${mdPath}`);
console.log(`Wrote ${jsonPath}`);
