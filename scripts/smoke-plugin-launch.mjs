#!/usr/bin/env node
/**
 * Launch smoke for the NeoZip plugin MCP entry. Reads plugins/neozip/mcp.json
 * and starts a server with the plugin env. CI uses the packed neozip-mcp binary
 * already on PATH; local runs use the workspace dist when present. Set
 * NEOZIP_PLUGIN_LAUNCH=npx to exercise the published pin from mcp.json.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Declared before the first fail() call, which cleans up whichever of these exist.
let home;
let child;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const launcher = JSON.parse(readFileSync(join(root, "plugins/neozip/mcp.json"), "utf8"));
const server = launcher.mcpServers?.["neozip-mcp"];
if (!server) fail("plugins/neozip/mcp.json is missing mcpServers.neozip-mcp");

const EXPECTED_TOOLS = [
  "compress",
  "extract",
  "list",
  "info",
  "test",
  "read_entry",
  "wiki_open",
  "prune_info",
];
const TIMEOUT_MS = 30_000;
home = mkdtempSync(join(tmpdir(), "neozip-plugin-smoke-"));
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^(NEOZIP_|TOKEN_SERVICE_|ZIPWIKI_)/.test(key)),
);
Object.assign(env, server.env ?? {}, {
  NEOZIP_CONNECTION_DIR: join(home, "connection"),
  NEOZIP_MCP_PROFILE_DIR: join(home, "mcp-profile"),
  NEOZIP_UNLOCK_PASSPHRASE: "test-only-passphrase",
  NEOZIP_MCP_REQUIRE_ACCOUNT: "false",
  NEOZIP_MCP_SANDBOX_PATHS: home,
  NEOZIP_MCP_STARTUP_SUMMARY: "false",
  NO_COLOR: "1",
});

const launch = resolveLaunch();
console.log(`plugin-smoke: launching ${launch.label}`);

child = spawn(launch.command, launch.args, { env, stdio: ["pipe", "pipe", "pipe"] });
let stdout = "";
let stderr = "";
const timer = setTimeout(() => {
  child.kill();
  fail(`no tools/list response within ${TIMEOUT_MS} ms\n${stderr}`);
}, TIMEOUT_MS);

const send = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);

child.on("error", (error) => fail(error.message));
child.on("exit", (code) => {
  if (code !== null && code !== 0) fail(`server exited ${code}\n${stderr}`);
});
child.stderr.on("data", (chunk) => {
  stderr += chunk;
});
child.stdout.on("data", (chunk) => {
  stdout += chunk;
  let nl;
  while ((nl = stdout.indexOf("\n")) >= 0) {
    const line = stdout.slice(0, nl).trim();
    stdout = stdout.slice(nl + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id === 1) {
      if (msg.error) fail(`initialize: ${JSON.stringify(msg.error)}`);
      send({ method: "notifications/initialized" });
      send({ id: 2, method: "tools/list", params: {} });
    } else if (msg.id === 2) {
      clearTimeout(timer);
      if (msg.error) fail(`tools/list: ${JSON.stringify(msg.error)}`);
      const names = (msg.result?.tools ?? []).map((tool) => tool.name);
      const missing = EXPECTED_TOOLS.filter((name) => !names.includes(name));
      if (missing.length) fail(`tools/list missing: ${missing.join(", ")}`);
      console.log(`plugin-smoke: ok tools/list (${names.length} tools)`);
      child.kill();
      rmSync(home, { recursive: true, force: true });
      process.exit(0);
    }
  }
});

send({
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "neozip-plugin-smoke", version: "0.0.0" },
  },
});

function resolveLaunch() {
  const mode = process.env.NEOZIP_PLUGIN_LAUNCH;
  if (mode === "npx") {
    return { command: server.command, args: server.args ?? [], label: `${server.command} ${(server.args ?? []).join(" ")}` };
  }
  if (process.env.NEOZIP_TEST_BINS === "path") {
    return { command: "neozip-mcp", args: [], label: "PATH neozip-mcp with plugin env" };
  }
  const dist = join(root, "packages/neozip-mcp/dist/index.js");
  if (existsSync(dist)) {
    return { command: process.execPath, args: [dist], label: "workspace neozip-mcp dist with plugin env" };
  }
  return { command: server.command, args: server.args ?? [], label: `${server.command} ${(server.args ?? []).join(" ")}` };
}

function fail(message) {
  console.error(`plugin-smoke: FAIL ${message}`);
  child?.kill();
  if (home) rmSync(home, { recursive: true, force: true });
  process.exit(1);
}
