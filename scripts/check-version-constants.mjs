#!/usr/bin/env node
/**
 * Version constants in source must match their package.json. `--fix` rewrites
 * them; `pnpm version-packages` runs it after changesets bump the versions.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fix = process.argv.includes("--fix");

const constants = [
  { pkg: "neozipkit", file: "src/core/version.ts", pattern: /(number: ')([^']+)(')/ },
  { pkg: "neozip-blockchain", file: "src/version.ts", pattern: /(VERSION = ')([^']+)(')/ },
  { pkg: "neozip-prune", file: "src/version.ts", pattern: /(VERSION = ')([^']+)(')/ },
  { pkg: "neozip-wiki", file: "src/version.ts", pattern: /(VERSION = ')([^']+)(')/ },
  { pkg: "neozip-mcp", file: "src/server.ts", pattern: /(version: ")([^"]+)(")/ },
];

let mismatches = 0;
for (const { pkg, file, pattern } of constants) {
  const dir = join(root, "packages", pkg);
  const expected = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;
  const source = readFileSync(join(dir, file), "utf8");
  const actual = source.match(pattern)?.[2];
  if (actual === expected) continue;
  const where = `packages/${pkg}/${file}`;
  if (fix && actual !== undefined) {
    writeFileSync(join(dir, file), source.replace(pattern, `$1${expected}$3`));
    console.log(`updated ${where}: ${actual} -> ${expected}`);
    continue;
  }
  mismatches++;
  console.error(`${where}: ${actual ?? "missing"} (expected ${expected})`);
}

if (mismatches > 0) {
  console.error(
    `\n${mismatches} version constant(s) differ from package.json. Run: node scripts/check-version-constants.mjs --fix`
  );
  process.exit(1);
}
console.log("Version constants match package.json.");
