#!/usr/bin/env node
// Smoke-test the installed neozip-mcp and neozip-connect bins found on PATH:
// neozip-connect --help, and an MCP initialize + tools/list round trip over stdio.
// Runs with an isolated, empty connection store so no real account is touched.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EXPECTED_TOOLS = ['compress', 'extract', 'list', 'info', 'test', 'read_entry'];
const TIMEOUT_MS = 30_000;

const home = mkdtempSync(join(tmpdir(), 'neozip-smoke-'));
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !/^(NEOZIP_|TOKEN_SERVICE_|ZIPWIKI_)/.test(k),
  ),
);
Object.assign(env, {
  NEOZIP_CONNECTION_DIR: join(home, 'connection'),
  NEOZIP_MCP_PROFILE_DIR: join(home, 'mcp-profile'),
  NEOZIP_UNLOCK_PASSPHRASE: 'test-only-passphrase',
  NEOZIP_MCP_REQUIRE_ACCOUNT: 'false',
  NEOZIP_MCP_SANDBOX_PATHS: home,
  NEOZIP_MCP_STARTUP_SUMMARY: 'false',
  NO_COLOR: '1',
});

function fail(message) {
  console.error(`smoke: FAIL ${message}`);
  rmSync(home, { recursive: true, force: true });
  process.exit(1);
}

function checkConnectHelp() {
  const r = spawnSync('neozip-connect', ['--help'], { env, encoding: 'utf8', timeout: TIMEOUT_MS });
  if (r.error) fail(`neozip-connect: ${r.error.message}`);
  if (r.status !== 0) fail(`neozip-connect --help exited ${r.status}\n${r.stderr}`);
  if (!`${r.stdout}${r.stderr}`.includes('NeoZip Connect')) fail('neozip-connect --help: missing banner');
  console.log('smoke: ok neozip-connect --help');
}

function checkMcpToolsList() {
  return new Promise((resolve) => {
    const child = spawn('neozip-mcp', [], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      fail(`neozip-mcp: no tools/list response within ${TIMEOUT_MS} ms\n${stderr}`);
    }, TIMEOUT_MS);

    const send = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);

    child.on('error', (err) => fail(`neozip-mcp: ${err.message}`));
    child.on('exit', (code) => {
      if (code !== null && code !== 0) fail(`neozip-mcp exited ${code}\n${stderr}`);
    });
    child.stderr.on('data', (d) => (stderr += d));
    child.stdout.on('data', (d) => {
      stdout += d;
      let nl;
      while ((nl = stdout.indexOf('\n')) >= 0) {
        const line = stdout.slice(0, nl).trim();
        stdout = stdout.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.id === 1) {
          if (msg.error) fail(`initialize: ${JSON.stringify(msg.error)}`);
          send({ method: 'notifications/initialized' });
          send({ id: 2, method: 'tools/list', params: {} });
        } else if (msg.id === 2) {
          clearTimeout(timer);
          if (msg.error) fail(`tools/list: ${JSON.stringify(msg.error)}`);
          const tools = msg.result?.tools ?? [];
          const names = tools.map((t) => t.name);
          const missing = EXPECTED_TOOLS.filter((t) => !names.includes(t));
          if (missing.length) fail(`tools/list missing: ${missing.join(', ')}`);
          const undescribed = tools.filter((t) => !t.inputSchema?.properties).map((t) => t.name);
          if (undescribed.length) fail(`tools/list has no parameters for: ${undescribed.join(', ')}`);
          console.log(`smoke: ok neozip-mcp tools/list (${names.length} tools)`);
          child.kill();
          resolve();
        }
      }
    });

    send({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'neozip-smoke', version: '0.0.0' },
      },
    });
  });
}

checkConnectHelp();
await checkMcpToolsList();
rmSync(home, { recursive: true, force: true });
