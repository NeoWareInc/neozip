#!/usr/bin/env node
/**
 * Plugin manifests, MCP launcher pins, and marketplace metadata must match
 * packages/neozip-mcp/package.json version. `--fix` rewrites them to match.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fix = process.argv.includes("--fix");
const expected = readJson("packages/neozip-mcp/package.json").version;

const PIN = /^neozip-mcp@(.+)$/;
const launcherPin = (json) =>
  (json.mcpServers?.["neozip-mcp"]?.args ?? []).find((a) => PIN.test(a))?.match(PIN)?.[1];

const checks = [
  { file: "plugins/neozip/plugin.json", get: (j) => j.version },
  { file: "plugins/neozip/.cursor-plugin/plugin.json", get: (j) => j.version },
  { file: "plugins/neozip/.claude-plugin/plugin.json", get: (j) => j.version },
  { file: "plugins/neozip/mcp.json", get: launcherPin },
  { file: "plugins/neozip/.mcp.json", get: launcherPin },
  { file: ".cursor-plugin/marketplace.json", get: (j) => j.metadata?.version },
  { file: ".claude-plugin/marketplace.json", get: (j) => j.metadata?.version },
  {
    file: ".claude-plugin/marketplace.json",
    label: "plugins[neozip].version",
    get: (j) => j.plugins?.find((p) => p.name === "neozip")?.version,
  },
];

let mismatches = 0;
for (const check of checks) {
  const actual = check.get(readJson(check.file));
  if (actual === expected) continue;
  const where = check.label ? `${check.file} ${check.label}` : check.file;
  if (fix && actual !== undefined) {
    writeFileSync(join(root, check.file), replaceVersionText(check.file, actual, expected));
    console.log(`updated ${where}: ${actual} -> ${expected}`);
    continue;
  }
  mismatches++;
  console.error(`${where}: ${actual ?? "missing"} (expected ${expected})`);
}

if (mismatches > 0) {
  console.error(
    `\n${mismatches} plugin pin(s) differ from neozip-mcp ${expected}. Run: node scripts/check-plugin-pins.mjs --fix`
  );
  process.exit(1);
}
console.log(`Plugin pins match neozip-mcp ${expected}.`);

function readJson(rel) {
  return JSON.parse(readFileSync(join(root, rel), "utf8"));
}

/** Rewrite only the version strings so manifest formatting stays as authored. */
function replaceVersionText(rel, from, to) {
  const text = readFileSync(join(root, rel), "utf8");
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text
    .replace(new RegExp(`neozip-mcp@${escaped}(?=")`, "g"), `neozip-mcp@${to}`)
    .replace(new RegExp(`("version"\\s*:\\s*")${escaped}(")`, "g"), `$1${to}$2`);
}
