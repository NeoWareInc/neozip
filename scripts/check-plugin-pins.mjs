#!/usr/bin/env node
/**
 * Plugin manifests, MCP launcher pins, marketplace metadata, MCP Registry
 * metadata, and install notes must match packages/neozip-mcp/package.json
 * version. `--fix` rewrites them to match.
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
const textPin = (text) => text.match(/neozip-mcp@([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)/)?.[1];

const checks = [
  { file: "plugins/neozip/plugin.json", get: (j) => j.version },
  { file: "plugins/neozip/.cursor-plugin/plugin.json", get: (j) => j.version },
  { file: "plugins/neozip/.claude-plugin/plugin.json", get: (j) => j.version },
  { file: "plugins/neozip/.codex-plugin/plugin.json", get: (j) => j.version },
  { file: "plugins/neozip/mcp.json", get: launcherPin },
  { file: "plugins/neozip/.mcp.json", get: launcherPin },
  { file: ".cursor-plugin/marketplace.json", get: (j) => j.metadata?.version },
  { file: ".claude-plugin/marketplace.json", get: (j) => j.metadata?.version },
  {
    file: ".claude-plugin/marketplace.json",
    label: "plugins[neozip].version",
    get: (j) => j.plugins?.find((p) => p.name === "neozip")?.version,
  },
  { file: "packages/neozip-mcp/server.json", get: (j) => j.version },
  {
    file: "packages/neozip-mcp/server.json",
    label: "packages[0].version",
    get: (j) => j.packages?.[0]?.version,
  },
  { file: "gemini-extension.json", get: (j) => j.version },
  { file: "gemini-extension.json", label: "mcpServers.neozip-mcp", get: launcherPin },
  { file: "mcp_config.json", get: launcherPin },
  { file: ".antigravity-plugin/plugin.json", get: (j) => j.version },
  { file: "llms-install.md", text: true, get: textPin },
  { file: "plugins/neozip/README.md", text: true, get: textPin },
];

let mismatches = 0;
for (const check of checks) {
  const actual = check.text ? check.get(readText(check.file)) : check.get(readJson(check.file));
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

function readText(rel) {
  return readFileSync(join(root, rel), "utf8");
}

/** Rewrite only the version strings so manifest formatting stays as authored. */
function replaceVersionText(rel, from, to) {
  const text = readFileSync(join(root, rel), "utf8");
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text
    .replace(new RegExp(`neozip-mcp@${escaped}(?![0-9A-Za-z.-])`, "g"), `neozip-mcp@${to}`)
    .replace(new RegExp(`neozip-mcp%40${escaped}(?![0-9A-Za-z.-])`, "g"), `neozip-mcp%40${to}`)
    .replace(new RegExp(`("version"\\s*:\\s*")${escaped}(")`, "g"), `$1${to}$2`);
}
