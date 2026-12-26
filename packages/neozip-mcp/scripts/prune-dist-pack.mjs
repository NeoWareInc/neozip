#!/usr/bin/env node
/**
 * Remove non-runtime artifacts from dist/ before npm pack (production tarball only).
 * Keeps only .js needed by neozip-mcp / neozip-connect bins.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");

/** Compiled entrypoints not referenced by package bins or runtime imports. */
const ORPHAN_RUNTIME = new Set(["connect-reset.js", "init-app.js"]);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, name.name);
    if (name.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function shouldPrune(file) {
  const base = path.basename(file);
  const rel = path.relative(dist, file);
  return (
    ORPHAN_RUNTIME.has(rel) ||
    rel.startsWith(`vendor${path.sep}`) ||
    base.endsWith(".d.ts") ||
    base.endsWith(".js.map")
  );
}

let removed = 0;
for (const file of walk(dist)) {
  if (shouldPrune(file)) {
    fs.rmSync(file, { force: true });
    removed++;
  }
}

console.error(`Pruned ${removed} non-runtime file(s) from dist/`);
