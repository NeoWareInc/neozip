#!/usr/bin/env node
// The package is CommonJS; mark the browser build folder as ESM for Node and bundlers.
const { writeFileSync } = require('fs');
const { join } = require('path');

const dir = process.argv[2];
if (!dir) {
  console.error('usage: mark-esm.js <dir>');
  process.exit(2);
}
writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ type: 'module' }, null, 2)}\n`);
