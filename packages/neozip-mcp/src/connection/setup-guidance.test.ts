import assert from "node:assert/strict";
import { AuthGuard } from "../security/auth.js";
import { isolateNeozipEnv, testConfig, type IsolatedEnv } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "../types/index.js";
import {
  checkCompressBlockchainPreflight,
  nextConnectCommandForCurrentConnection,
} from "./setup-guidance.js";
import { createConnection } from "./core.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-connection-passphrase" });
});

afterAll(() => {
  env.restore();
});

describe("setup-guidance", () => {
  it("suggests register when no profile", () => {
    assert.match(
      nextConnectCommandForCurrentConnection(),
      /neozip-connect register --email/
    );
  });

  it("preflight tokenize lists missing wallet and next command", () => {
    const config = testConfig<NeoZipMcpConfig>("mcp");
    const auth = new AuthGuard(config);
    const msg = checkCompressBlockchainPreflight(
      { timestamp: false, tokenize: true, recipientEmails: false },
      config,
      auth
    );
    assert.ok(msg);
    assert.match(msg, /options\.tokenize/);
    assert.match(msg, /neozip-connect/);
    assert.match(msg, /reload MCP/i);
  });

  it("returns interactive wizard when a connection shell exists", () => {
    createConnection({
      label: "guidance",
      tokenServiceUrl: "https://testnet.token-service.neozip.io",
    });
    const cmd = nextConnectCommandForCurrentConnection();
    assert.match(cmd, /neozip-connect register --email/);
  });
});
