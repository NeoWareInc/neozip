#!/usr/bin/env node
/**
 * Regenerate the golden fixtures in <repo>/test-corpus/zipwiki/ from
 * tests/helpers/fixtures-generate.ts. TypeScript sources load through a
 * transpile-only require hook, so the script needs only the dev dependency
 * `typescript` (and Node's require(esm) for neozip-test-kit/core).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (parent && parent.filename && parent.filename.endsWith('.ts') && /^\.{1,2}\/.*\.js$/.test(request)) {
    const tsPath = path.resolve(path.dirname(parent.filename), request.replace(/\.js$/, '.ts'));
    if (fs.existsSync(tsPath)) return tsPath;
  }
  return resolveFilename.call(this, request, parent, ...rest);
};

require.extensions['.ts'] = function (module, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  module._compile(outputText, filename);
};

const { writeGoldenFixtures } = require('../tests/helpers/fixtures-generate.ts');
writeGoldenFixtures();
