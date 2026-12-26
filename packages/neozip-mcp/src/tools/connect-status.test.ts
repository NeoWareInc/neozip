import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { AuthGuard } from "../security/auth.js";
import { isolateNeozipEnv, testConfig, type IsolatedEnv } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "../types/index.js";
import {
  buildConnectStatusReport,
  executeConnectStatus,
} from "./connect-status.js";
import { createConnection, saveAccessToken } from "../connection/core.js";

let env: IsolatedEnv;
let testDir: string;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-connection-passphrase" });
  testDir = process.env.NEOZIP_CONNECTION_DIR!;
});

afterAll(() => {
  env.restore();
});

describe("connect_status", () => {
  it("reports no_profile with compress options not ready", () => {
    const config = testConfig<NeoZipMcpConfig>("mcp");
    const auth = new AuthGuard(config);
    const report = buildConnectStatusReport(config, auth);

    assert.equal(report.phase, "no_profile");
    assert.equal(report.compressOptions.tokenize.ready, false);
    assert.match(report.nextCommand, /neozip-connect/);
    assert.match(report.scriptableNextCommand, /neozip-connect/);
    assert.equal(report.storeHealth.status, "ok");
  });

  it("reports unrecoverable store when secrets cannot be read", () => {
    const conn = createConnection({ label: "locked" });
    writeFileSync(
      join(testDir, "connections", conn.id, "secrets.enc"),
      "not-valid-ciphertext",
      { mode: 0o600 }
    );

    const config = testConfig<NeoZipMcpConfig>("mcp");
    const report = buildConnectStatusReport(config, new AuthGuard(config));
    assert.equal(report.storeHealth.status, "unrecoverable");
    assert.equal(report.readableConnectionCount, 0);
    assert.equal(report.connectionCount, 1);
  });

  it("executeConnectStatus returns JSON with success flag", async () => {
    const conn = createConnection({ label: "partial" });
    saveAccessToken(conn.id, "tok", "user@example.com");

    const config = testConfig<NeoZipMcpConfig>("mcp", {
      tokenServiceUrl: "https://testnet.token-service.neozip.io",
      recipientEmail: "user@example.com",
      recipientEmailSource: "mcp-profile",
    });
    const result = await executeConnectStatus(
      { options: { format: "json" } },
      config,
      new AuthGuard(config)
    );
    const text = result.content[0]?.text ?? "";
    assert.doesNotMatch(text, /^Error:/);
    const data = JSON.parse(text);
    assert.equal(data.success, true);
    assert.equal(data.phase, "no_wallet");
    assert.equal(data.compressOptions.timestamp.ready, true);
  });

  it("text output includes compress and tool readiness sections", async () => {
    const config = testConfig<NeoZipMcpConfig>("mcp");
    const result = await executeConnectStatus({}, config, new AuthGuard(config));
    const text = result.content[0]?.text ?? "";
    assert.match(text, /compress options/);
    assert.match(text, /other blockchain tools/);
    assert.match(text, /Interactive wizard/);
  });
});
