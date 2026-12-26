import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";

let env: IsolatedEnv;
let connectionDir: string;
let legacyDir: string;
let resetConnectionStore: typeof import("./reset.js").resetConnectionStore;

beforeAll(async () => {
  env = isolateNeozipEnv();
  connectionDir = process.env.NEOZIP_CONNECTION_DIR!;
  legacyDir = process.env.NEOZIP_MCP_PROFILE_DIR!;
  mkdirSync(join(connectionDir, "connections", "abc"), { recursive: true });
  writeFileSync(join(connectionDir, "manifest.json"), "{}");
  mkdirSync(join(legacyDir, "secrets"), { recursive: true });
  writeFileSync(join(legacyDir, "profiles.json"), '{"version":1,"profiles":[]}');
  // legacy-profile-reader.ts reads NEOZIP_MCP_PROFILE_DIR at import time.
  vi.resetModules();
  ({ resetConnectionStore } = await import("./reset.js"));
});

afterAll(() => {
  env.restore();
});

describe("connection/reset", () => {
  it("removes connection dir and legacy mcp dir", () => {
    const out = resetConnectionStore();
    assert.equal(out.removedConnection, true);
    assert.equal(out.removedLegacy, true);
    assert.equal(out.connectionDir, connectionDir);
    assert.equal(out.legacyMcpDir, legacyDir);
  });
});
