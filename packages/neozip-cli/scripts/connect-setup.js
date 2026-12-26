#!/usr/bin/env node
/**
 * Start the interactive Token Service setup wizard (`neozip connect`).
 *
 * Usage:
 *   pnpm setup
 *   pnpm neozip-connect
 *   node scripts/connect-setup.js [connect-args...]
 *
 * Extra args are passed through, e.g. `node scripts/connect-setup.js status`.
 * The bare wizard requires a TTY.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const extra = process.argv.slice(2);
const needsTty = extra.length === 0 || extra[0] === 'wizard' || extra[0] === 'settings';

if (needsTty && !process.stdin.isTTY) {
  console.error('Interactive setup requires a TTY. Run this from a terminal:');
  console.error('  pnpm setup');
  process.exit(1);
}

const root = path.resolve(__dirname, '..');
const distEntry = path.join(root, 'dist', 'src', 'index.js');
const [cmd, args] = fs.existsSync(distEntry)
  ? [process.execPath, [path.join(root, 'bin', 'neozip'), 'connect', ...extra]]
  : ['pnpm', ['exec', 'ts-node', 'src/neozip.ts', 'connect', ...extra]];

const child = spawn(cmd, args, {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});

child.on('error', (err) => {
  console.error(err.message || String(err));
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
