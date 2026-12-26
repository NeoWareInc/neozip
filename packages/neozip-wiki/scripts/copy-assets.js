#!/usr/bin/env node
// Copies the OKF rule markdown next to the compiled loader so readers of the
// package can see the rules that produced their concept cards.
const { cpSync, mkdirSync, readdirSync, statSync } = require('fs');
const { join } = require('path');

const src = join(__dirname, '..', 'src', 'okf', 'rules');
const dest = join(__dirname, '..', 'dist', 'okf', 'rules');

function copyMarkdown(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const abs = join(from, name);
    if (statSync(abs).isDirectory()) copyMarkdown(abs, join(to, name));
    else if (name.endsWith('.md')) cpSync(abs, join(to, name));
  }
}

copyMarkdown(src, dest);
