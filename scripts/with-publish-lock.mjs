#!/usr/bin/env node
/**
 * Serialize npm publish lifecycle scripts across workspace packages.
 * Changesets publishes unpublished packages in parallel; prune/wiki rebuilds
 * must not overlap CLI/MCP TypeScript compiles that import those packages.
 *
 *   node ../../scripts/with-publish-lock.mjs pnpm run build
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const command = process.argv.slice(2);
if (command.length === 0) {
  console.error("with-publish-lock: missing command");
  process.exit(1);
}

const lockDir = join(tmpdir(), "neozip-changeset-publish.lock");
const pidFile = join(lockDir, "pid");
const started = Date.now();
const timeoutMs = 10 * 60 * 1000;

function pidIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function tryAcquire() {
  try {
    mkdirSync(lockDir);
    writeFileSync(pidFile, String(process.pid));
    return true;
  } catch (error) {
    if (error && error.code !== "EEXIST") throw error;
    try {
      const holder = Number(readFileSync(pidFile, "utf8"));
      if (!pidIsAlive(holder)) {
        rmSync(lockDir, { recursive: true, force: true });
      }
    } catch {
      // Lock exists but pid is unreadable; wait and retry.
    }
    return false;
  }
}

while (!tryAcquire()) {
  if (Date.now() - started > timeoutMs) {
    console.error("with-publish-lock: timed out waiting for the publish lock");
    process.exit(1);
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
}

let status = 1;
try {
  const result = spawnSync(command[0], command.slice(1), {
    stdio: "inherit",
    env: process.env,
  });
  status = result.status ?? 1;
} finally {
  rmSync(lockDir, { recursive: true, force: true });
}

process.exit(status);
