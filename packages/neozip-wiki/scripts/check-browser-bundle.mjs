#!/usr/bin/env node
// Bundle dist/browser-esm for a browser platform and fail on any Node built-in.
import { build } from 'esbuild';
import { builtinModules } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'dist', 'browser-esm', 'browser', 'index.js');
if (!existsSync(entry)) {
  console.error(`check-browser-bundle: missing ${entry}; run pnpm run build first`);
  process.exit(2);
}

const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
const offenders = [];

const result = await build({
  entryPoints: [entry],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'esm',
  metafile: true,
  logLevel: 'silent',
  plugins: [
    {
      name: 'no-node-builtins',
      setup(b) {
        b.onResolve({ filter: /.*/ }, (args) => {
          if (builtins.has(args.path) && !args.importer.includes('node_modules')) {
            offenders.push(`${args.path} imported by ${args.importer}`);
          }
          return undefined;
        });
      },
    },
  ],
});

const own = Object.keys(result.metafile.inputs).filter((p) => !p.includes('node_modules'));
const nodeOnly = own.filter((p) => /[\\/](archive|access|okf|cli)[\\/]/.test(p));
if (offenders.length > 0 || nodeOnly.length > 0) {
  for (const line of offenders) console.error(`node built-in: ${line}`);
  for (const line of nodeOnly) console.error(`node-only module in browser bundle: ${line}`);
  process.exit(1);
}
const bytes = result.outputFiles.reduce((n, f) => n + f.contents.byteLength, 0);
console.log(
  `check-browser-bundle: ok (${own.length} neozip-wiki modules, ${(bytes / 1024).toFixed(0)} KB bundled, no Node built-ins)`
);
