#!/usr/bin/env node
/**
 * Interactive / manual CLI demo runner (replaces the ~70 ad-hoc demo entries
 * that used to live in `package.json`).
 *
 * Always invokes the BUILT CLI binaries (`bin/neozip`, `bin/neounzip`, `bin/neolist`
 * or `NEOZIP_BIN_*` overrides), reads fixtures from `/test-corpus` via
 * `neozip-test-kit/core`, and writes outputs under an OS temp directory
 * (`$TMPDIR/neozip-cli-demos`, or `--out <dir>`) — never into the repo or `/test-corpus`.
 *
 * Usage:
 *   node scripts/demo.mjs --list
 *   node scripts/demo.mjs <demo-name> [--out <dir>]
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture } from 'neozip-test-kit/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  let outDir = join(tmpdir(), 'neozip-cli-demos');
  let list = false;
  let help = false;
  let name = null;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list' || a === '-l') list = true;
    else if (a === '--help' || a === '-h') help = true;
    else if (a === '--out' && argv[i + 1]) outDir = resolve(argv[++i]);
    else if (a.startsWith('--out=')) outDir = resolve(a.slice('--out='.length));
    else if (!a.startsWith('-') && !name) name = a;
  }
  return { outDir, list, help, name };
}

function sampleFiles() {
  const dir = fixture('sample');
  return readdirSync(dir)
    .filter((n) => !n.startsWith('.'))
    .sort()
    .map((n) => join(dir, n));
}

function smallSmFiles() {
  const dir = fixture('small/test-sm');
  return readdirSync(dir)
    .filter((n) => !n.startsWith('.'))
    .sort()
    .map((n) => join(dir, n));
}

function resolveCliBin(binName) {
  const envKey = `NEOZIP_BIN_${binName.toUpperCase()}`;
  if (process.env[envKey]) return [process.env[envKey]];
  if (process.env.NEOZIP_TEST_BINS === 'path') return [binName];

  const distEntry = join(ROOT, 'dist', 'src', 'index.js');
  if (!existsSync(distEntry)) {
    console.error(`Built CLI not found at ${distEntry} — run 'pnpm --filter neozip-cli build' first.`);
    process.exit(1);
  }
  return [process.execPath, join(ROOT, 'bin', binName)];
}

function execBin(binName, args, cwd) {
  const [cmd, ...prefix] = resolveCliBin(binName);
  console.log(`$ ${binName} ${args.join(' ')}`);
  const res = spawnSync(cmd, [...prefix, ...args], {
    cwd,
    stdio: 'inherit',
  });
  if (res.error) throw res.error;
  return res.status ?? 1;
}

function buildDemoCatalog(outDir) {
  const sampleNzip = join(outDir, 'sample.nzip');
  const sampleEnc = join(outDir, 'sample-encrypted.nzip');
  const smNzip = join(outDir, 'sm.nzip');
  const smEnc = join(outDir, 'sm-encrypted.nzip');

  const ensureSample = () => {
    if (!existsSync(sampleNzip)) {
      execBin('neozip', ['-j', '-q', sampleNzip, ...sampleFiles()], outDir);
    }
  };
  const ensureSampleEnc = () => {
    if (!existsSync(sampleEnc)) {
      execBin('neozip', ['-e', '-P', 'pass123', '-j', '-q', sampleEnc, ...sampleFiles()], outDir);
    }
  };
  const ensureSm = () => {
    if (!existsSync(smNzip)) {
      execBin('neozip', ['-j', '-q', smNzip, ...smallSmFiles()], outDir);
    }
  };
  const ensureSmEnc = () => {
    if (!existsSync(smEnc)) {
      execBin('neozip', ['-e', '-P', 'pass123', '-j', '-q', smEnc, ...smallSmFiles()], outDir);
    }
  };

  /** @type {Record<string, { desc: string, run: () => number }>} */
  return {
    // --- NeoZip creation demos ---
    neozip: {
      desc: 'Create zstd archive of sample corpus',
      run: () => execBin('neozip', ['-j', sampleNzip, ...sampleFiles()], outDir),
    },
    'neozip-ts': {
      desc: 'Create sample archive with Token Service timestamp (-ts)',
      run: () => execBin('neozip', ['-ts', '-j', join(outDir, 'sample-ts.nzip'), ...sampleFiles()], outDir),
    },
    'neozip-b': {
      desc: 'Create sample archive with blockchain tokenization (-b)',
      run: () => execBin('neozip', ['-b', '-j', join(outDir, 'sample-b.nzip'), ...sampleFiles()], outDir),
    },
    'neozip-bd': {
      desc: 'Create sample archive with default blockchain token (-bd)',
      run: () => execBin('neozip', ['-bd', '-j', join(outDir, 'sample-bd.nzip'), ...sampleFiles()], outDir),
    },
    'neozip-bm': {
      desc: 'Create sample archive minting a new blockchain token (-bm)',
      run: () => execBin('neozip', ['-bm', '-j', join(outDir, 'sample-bm.nzip'), ...sampleFiles()], outDir),
    },
    'neozip-encrypted': {
      desc: 'Create AES-256 encrypted sample archive (-e -P pass123)',
      run: () => execBin('neozip', ['-e', '-P', 'pass123', '-j', sampleEnc, ...sampleFiles()], outDir),
    },
    'neozip-sm': {
      desc: 'Create small sample archive from /test-corpus/small/test-sm',
      run: () => execBin('neozip', ['-j', smNzip, ...smallSmFiles()], outDir),
    },
    'neozip-sm-ts': {
      desc: 'Create small sample archive with Token Service timestamp (-ts)',
      run: () => execBin('neozip', ['-ts', '-j', join(outDir, 'sm-ts.nzip'), ...smallSmFiles()], outDir),
    },
    'neozip-sm-encrypted': {
      desc: 'Create encrypted small sample archive (-e -P pass123)',
      run: () => execBin('neozip', ['-e', '-P', 'pass123', '-j', smEnc, ...smallSmFiles()], outDir),
    },
    'neozip-prune-help': {
      desc: 'Display neozip prune subcommand help',
      run: () => execBin('neozip', ['prune', '--help'], outDir),
    },

    // --- NeoUnzip extraction & test demos ---
    neounzip: {
      desc: 'Extract sample archive to temp dir',
      run: () => (ensureSample(), execBin('neounzip', ['-o', sampleNzip, join(outDir, 'sample-out')], outDir)),
    },
    'neounzip-in-memory': {
      desc: 'Extract sample archive using --in-memory mode',
      run: () =>
        (ensureSample(),
        execBin('neounzip', ['--in-memory', '-o', sampleNzip, join(outDir, 'sample-mem')], outDir)),
    },
    'neounzip-encrypted': {
      desc: 'Extract AES-encrypted sample archive (-P pass123)',
      run: () =>
        (ensureSampleEnc(),
        execBin('neounzip', ['-o', '-P', 'pass123', sampleEnc, join(outDir, 'sample-enc-out')], outDir)),
    },
    'neounzip-sm': {
      desc: 'Extract small sample archive',
      run: () => (ensureSm(), execBin('neounzip', ['-o', smNzip, join(outDir, 'sm-out')], outDir)),
    },
    'neounzip-sm-in-memory': {
      desc: 'Extract small sample archive using --in-memory',
      run: () => (ensureSm(), execBin('neounzip', ['--in-memory', '-o', smNzip, join(outDir, 'sm-mem')], outDir)),
    },
    'neounzip-sm-encrypted': {
      desc: 'Extract encrypted small sample archive (-P pass123)',
      run: () =>
        (ensureSmEnc(), execBin('neounzip', ['-o', '-P', 'pass123', smEnc, join(outDir, 'sm-enc-out')], outDir)),
    },
    'neounzip-sm-encrypted-in-memory': {
      desc: 'Extract encrypted small sample archive (--in-memory -P pass123)',
      run: () =>
        (ensureSmEnc(),
        execBin('neounzip', ['--in-memory', '-o', '-P', 'pass123', smEnc, join(outDir, 'sm-enc-mem')], outDir)),
    },
    'neounzip-infozip-encrypted': {
      desc: 'Extract Info-ZIP ZipCrypto sample fixture',
      run: () =>
        execBin(
          'neounzip',
          ['-o', '-P', 'pass123', fixture('zip-interop/sample-encrypted.zip'), join(outDir, 'infozip-enc')],
          outDir,
        ),
    },
    'neounzip-infozip-encrypted-in-memory': {
      desc: 'Extract Info-ZIP ZipCrypto sample fixture (--in-memory)',
      run: () =>
        execBin(
          'neounzip',
          [
            '--in-memory',
            '-o',
            '-P',
            'pass123',
            fixture('zip-interop/sample-encrypted.zip'),
            join(outDir, 'infozip-enc-mem'),
          ],
          outDir,
        ),
    },
    'neounzip-infozip-encrypted-sm': {
      desc: 'Extract Info-ZIP encrypted small fixture',
      run: () =>
        execBin(
          'neounzip',
          ['-o', '-P', 'pass123', fixture('zip-interop/encrypted-sm.zip'), join(outDir, 'infozip-sm')],
          outDir,
        ),
    },
    'neounzip-infozip-encrypted-sm-in-memory': {
      desc: 'Extract Info-ZIP encrypted small fixture (--in-memory)',
      run: () =>
        execBin(
          'neounzip',
          [
            '--in-memory',
            '-o',
            '-P',
            'pass123',
            fixture('zip-interop/encrypted-sm.zip'),
            join(outDir, 'infozip-sm-mem'),
          ],
          outDir,
        ),
    },
    'neounzip-infozip-aes-sm': {
      desc: 'Extract WinZip AES-256 sample fixture',
      run: () =>
        execBin(
          'neounzip',
          ['-o', '-P', 'pass123', fixture('zip-interop/sample-encrypted-aes.zip'), join(outDir, 'aes-sm')],
          outDir,
        ),
    },
    'neounzip-infozip-aes-sm-in-memory': {
      desc: 'Extract WinZip AES-256 sample fixture (--in-memory)',
      run: () =>
        execBin(
          'neounzip',
          [
            '--in-memory',
            '-o',
            '-P',
            'pass123',
            fixture('zip-interop/sample-encrypted-aes.zip'),
            join(outDir, 'aes-sm-mem'),
          ],
          outDir,
        ),
    },
    'neounzip-infozip-stored': {
      desc: 'Extract Info-ZIP stored encrypted sample fixture',
      run: () =>
        execBin(
          'neounzip',
          ['-o', '-P', 'pass123', fixture('zip-interop/sample-encrypted-stored.zip'), join(outDir, 'stored-enc')],
          outDir,
        ),
    },
    'neounzip-infozip-stored-in-memory': {
      desc: 'Extract Info-ZIP stored encrypted sample fixture (--in-memory)',
      run: () =>
        execBin(
          'neounzip',
          [
            '--in-memory',
            '-o',
            '-P',
            'pass123',
            fixture('zip-interop/sample-encrypted-stored.zip'),
            join(outDir, 'stored-enc-mem'),
          ],
          outDir,
        ),
    },
    'neounzip-zip64': {
      desc: 'Extract ZIP64 sample fixture',
      run: () =>
        execBin('neounzip', ['-o', fixture('zip-interop/sample-zip64.zip'), join(outDir, 'zip64-out')], outDir),
    },
    'neounzip-zip64-in-memory': {
      desc: 'Extract ZIP64 sample fixture (--in-memory)',
      run: () =>
        execBin(
          'neounzip',
          ['--in-memory', '-o', fixture('zip-interop/sample-zip64.zip'), join(outDir, 'zip64-mem')],
          outDir,
        ),
    },
    'neounzip-test': {
      desc: 'Test integrity (-t) of sample archive',
      run: () => (ensureSample(), execBin('neounzip', ['-t', sampleNzip], outDir)),
    },
    'neounzip-test-in-memory': {
      desc: 'Test integrity (--in-memory -t) of sample archive',
      run: () => (ensureSample(), execBin('neounzip', ['--in-memory', '-t', sampleNzip], outDir)),
    },
    'neounzip-zip64-test': {
      desc: 'Test integrity (-t) of ZIP64 sample fixture',
      run: () => execBin('neounzip', ['-t', fixture('zip-interop/sample-zip64.zip')], outDir),
    },
    'neounzip-zip64-test-in-memory': {
      desc: 'Test integrity (--in-memory -t) of ZIP64 sample fixture',
      run: () => execBin('neounzip', ['--in-memory', '-t', fixture('zip-interop/sample-zip64.zip')], outDir),
    },
    'neounzip-bad-test': {
      desc: 'Demonstrate integrity failure on corrupted sample-bad.zip',
      run: () => execBin('neounzip', ['-t', fixture('zip-interop/sample-bad.zip')], outDir),
    },
    'neounzip-comments': {
      desc: 'Display archive comment (-z) from Info-ZIP fixture',
      run: () => execBin('neounzip', ['-z', fixture('zip-interop/infozip-archive-comment.zip')], outDir),
    },
    'neounzip-mixed-comments': {
      desc: 'Display archive comment (-z) from mixed-comments fixture',
      run: () => execBin('neounzip', ['-z', fixture('zip-interop/infozip-mixed-comments.zip')], outDir),
    },
    'neounzip-extract-comments': {
      desc: 'Extract mixed-comments Info-ZIP fixture',
      run: () =>
        execBin(
          'neounzip',
          ['-o', fixture('zip-interop/infozip-mixed-comments.zip'), join(outDir, 'comments-extracted')],
          outDir,
        ),
    },

    // --- NeoList listing & format demos ---
    neolist: {
      desc: 'List sample archive (default table)',
      run: () => (ensureSample(), execBin('neolist', [sampleNzip], outDir)),
    },
    'neolist-in-memory': {
      desc: 'List sample archive using --in-memory',
      run: () => (ensureSample(), execBin('neolist', ['--in-memory', sampleNzip], outDir)),
    },
    'neolist-encrypted': {
      desc: 'List encrypted sample archive',
      run: () => (ensureSampleEnc(), execBin('neolist', [sampleEnc], outDir)),
    },
    'neolist-sm': {
      desc: 'List small sample archive',
      run: () => (ensureSm(), execBin('neolist', [smNzip], outDir)),
    },
    'neolist-sm-encrypted': {
      desc: 'List encrypted small sample archive',
      run: () => (ensureSmEnc(), execBin('neolist', [smEnc], outDir)),
    },
    'neolist-infozip': {
      desc: 'List Info-ZIP standard test fixture',
      run: () => execBin('neolist', [fixture('zip-interop/infozip-test.zip')], outDir),
    },
    'neolist-infozip-encrypted': {
      desc: 'List Info-ZIP ZipCrypto sample fixture',
      run: () => execBin('neolist', [fixture('zip-interop/sample-encrypted.zip')], outDir),
    },
    'neolist-infozip-encrypted-sm': {
      desc: 'List Info-ZIP encrypted small fixture',
      run: () => execBin('neolist', [fixture('zip-interop/encrypted-sm.zip')], outDir),
    },
    'neolist-infozip-aes-sm': {
      desc: 'List WinZip AES-256 sample fixture',
      run: () => execBin('neolist', [fixture('zip-interop/sample-encrypted-aes.zip')], outDir),
    },
    'neolist-infozip-stored': {
      desc: 'List Info-ZIP stored encrypted sample fixture',
      run: () => execBin('neolist', [fixture('zip-interop/sample-encrypted-stored.zip')], outDir),
    },
    'neolist-zip64': {
      desc: 'List ZIP64 sample fixture',
      run: () => execBin('neolist', [fixture('zip-interop/sample-zip64.zip')], outDir),
    },
    'neolist-verbose': {
      desc: 'List sample archive in verbose central-directory mode (-v)',
      run: () => (ensureSample(), execBin('neolist', ['-v', sampleNzip], outDir)),
    },
    'neolist-json': {
      desc: 'List sample archive in JSON format (-j)',
      run: () => (ensureSample(), execBin('neolist', ['-j', sampleNzip], outDir)),
    },
    'neolist-short': {
      desc: 'List sample archive in short format (-s)',
      run: () => (ensureSample(), execBin('neolist', ['-s', sampleNzip], outDir)),
    },
    'neolist-unix': {
      desc: 'List sample archive in Unix ls-style format (-u)',
      run: () => (ensureSample(), execBin('neolist', ['-u', sampleNzip], outDir)),
    },
    'neolist-basic': {
      desc: 'List sample archive in basic format (-b)',
      run: () => (ensureSample(), execBin('neolist', ['-b', sampleNzip], outDir)),
    },
    'neolist-1': {
      desc: 'List sample archive filenames only (-1)',
      run: () => (ensureSample(), execBin('neolist', ['-1', sampleNzip], outDir)),
    },
    'neolist-2': {
      desc: 'List sample archive filenames with headers (-2)',
      run: () => (ensureSample(), execBin('neolist', ['-2', sampleNzip], outDir)),
    },
    'neolist-T': {
      desc: 'List sample archive with sortable decimal timestamps (-T)',
      run: () => (ensureSample(), execBin('neolist', ['-T', sampleNzip], outDir)),
    },
    'neolist-C': {
      desc: 'List sample archive with case-insensitive filter (-C -i "REF*")',
      run: () => (ensureSample(), execBin('neolist', ['-C', '-i', 'REF*', sampleNzip], outDir)),
    },
    'neolist-comments': {
      desc: 'List Info-ZIP archive-comment fixture',
      run: () => execBin('neolist', [fixture('zip-interop/infozip-archive-comment.zip')], outDir),
    },
    'neolist-file-comments': {
      desc: 'List Info-ZIP file-comments fixture',
      run: () => execBin('neolist', [fixture('zip-interop/infozip-file-comments.zip')], outDir),
    },
    'neolist-mixed-comments': {
      desc: 'List Info-ZIP mixed-comments fixture',
      run: () => execBin('neolist', [fixture('zip-interop/infozip-mixed-comments.zip')], outDir),
    },
    'neolist-no-comments': {
      desc: 'List Info-ZIP mixed-comments fixture suppressing comments (--no-comments)',
      run: () => execBin('neolist', ['--no-comments', fixture('zip-interop/infozip-mixed-comments.zip')], outDir),
    },
  };
}

const { outDir, list, help, name } = parseArgs(process.argv.slice(2));
const catalog = buildDemoCatalog(outDir);

if (help || (!list && !name)) {
  console.log(`Usage:
  node scripts/demo.mjs --list
  node scripts/demo.mjs <demo-name> [--out <dir>]

Runs the built NeoZip CLI binaries against fixtures in /test-corpus and writes
temporary output under ${outDir}.
Note: To regenerate Info-ZIP interop fixtures, see /test-corpus/zip-interop/regenerate.sh.`);
  process.exit(help ? 0 : 1);
}

if (list) {
  console.log('Available NeoZip CLI demos:\n');
  const width = Math.max(...Object.keys(catalog).map((k) => k.length));
  for (const [key, entry] of Object.entries(catalog)) {
    console.log(`  ${key.padEnd(width + 2)} ${entry.desc}`);
  }
  console.log(`\nTotal: ${Object.keys(catalog).length} demos`);
  process.exit(0);
}

const chosen = catalog[name];
if (!chosen) {
  console.error(`Unknown demo '${name}'. Run 'node scripts/demo.mjs --list' to see available demos.`);
  process.exit(10);
}

mkdirSync(outDir, { recursive: true });
console.log(`=== Demo: ${name} (${chosen.desc}) ===`);
console.log(`Output dir: ${outDir}\n`);
const code = chosen.run();
process.exit(code);
