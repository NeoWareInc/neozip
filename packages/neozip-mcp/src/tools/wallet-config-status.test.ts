import assert from "node:assert/strict";
import { AuthGuard } from "../security/auth.js";
import { isolateNeozipEnv, testConfig, type IsolatedEnv } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "../types/index.js";
import {
  buildWalletConfigStatusReport,
  executeWalletConfigStatus,
} from "./wallet-config-status.js";


let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv();
});

afterAll(() => {
  env.restore();
});

describe("wallet_config_status", () => {
  it("report omits secret values", () => {
    const secretKey =
      "0x0123456789012345678901234567890123456789012345678901234567890123456";
    const config = testConfig<NeoZipMcpConfig>("mcp", {
      walletKey: secretKey,
      walletKeySource: "mcp-profile",
      identityPrivateKeyHex: "a".repeat(64),
      tokenServiceAccessToken: "super-secret-bearer-token",
      recipientEmail: "alice@example.com",
      recipientEmailSource: "mcp-profile",
    });
    const report = buildWalletConfigStatusReport(config, new AuthGuard(config));
    const json = JSON.stringify(report);
    assert.ok(!json.includes(secretKey));
    assert.ok(!json.includes("super-secret-bearer-token"));
    assert.ok(!json.includes("a".repeat(64)));
    assert.equal(report.flags.identityPrivateKeyHex, true);
    assert.equal(report.readiness.recipientDecryptUnwrapPath, "env-hex");
    assert.equal(report.recipientEmail.masked, "al***@example.com");
  });

  it("JSON output includes readiness fields", async () => {
    const result = await executeWalletConfigStatus(
      { options: { format: "json" } },
      testConfig<NeoZipMcpConfig>("mcp", { walletKeySource: null }),
      new AuthGuard(testConfig<NeoZipMcpConfig>("mcp"))
    );
    const text = result.content[0]?.text ?? "";
    const parsed = JSON.parse(text) as {
      readiness: { mintReady: boolean };
      walletKey: { configured: boolean };
    };
    assert.equal(parsed.walletKey.configured, false);
    assert.equal(parsed.readiness.mintReady, false);
  });
});
