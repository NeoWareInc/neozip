#!/usr/bin/env node
/**
 * Refuse to publish a dev build: dist/ must have no source maps, no
 * sourceMappingURL references, and no doc comments in emitted JavaScript.
 * Declarations (.d.ts) keep their comments.
 *
 *   node scripts/check-publish.mjs [distDir]
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const problems = [];

function stripMaps(dir) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) {
      stripMaps(abs);
      continue;
    }
    if (name.endsWith('.map')) rmSync(abs);
  }
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) {
      walk(abs);
      continue;
    }
    const rel = relative(process.cwd(), abs);
    if (name.endsWith('.map')) {
      problems.push(`${rel}: source map`);
      continue;
    }
    if (!/\.(c|m)?js$/.test(name)) continue;
    const text = readFileSync(abs, 'utf8');
    if (text.includes('sourceMappingURL=')) problems.push(`${rel}: sourceMappingURL`);
    if (/^\s*\/\*\*/m.test(text)) problems.push(`${rel}: doc comment`);
  }
}

stripMaps(dist);
walk(dist);

const wasm = join(dist, 'flate', 'preflate.wasm');
if (!existsSync(wasm)) {
  problems.push('dist/flate/preflate.wasm: missing (run pnpm run build:preflate)');
}
const glue = join(dist, 'flate', 'neozip_preflate_wasm.js');
if (!existsSync(glue)) {
  problems.push('dist/flate/neozip_preflate_wasm.js: missing (copy assets glue or build:preflate)');
}

if (problems.length > 0) {
  console.error(
    `check-publish: ${problems.length} problem(s); run the publish build (pnpm run build:publish)`
  );
  for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`check-publish: ok (${dist})`);
