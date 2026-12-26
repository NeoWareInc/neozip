import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import { createConnection, saveAccessToken, saveEvmWallet } from "./store.js";
import { readConnectionCredentials } from "./credentials.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-connection-passphrase" });
});

afterAll(() => {
  env.restore();
});

describe("connection/credentials", () => {
  it("returns empty credentials when no active connection", () => {
    const creds = readConnectionCredentials();
    assert.equal(creds.connectionId, null);
    assert.equal(creds.recipientEmail, null);
    assert.equal(creds.walletKey, null);
  });

  it("reads verified email, token, wallet, and URL from connect store", () => {
    const conn = createConnection({
      label: "creds-test",
      tokenServiceUrl: "https://testnet.token-service.neozip.io",
    });
    saveAccessToken(conn.id, "connect-token", "user@example.com");
    saveEvmWallet(conn.id, "c".repeat(64), "0x3333333333333333333333333333333333333333");

    const creds = readConnectionCredentials();
    assert.equal(creds.connectionId, conn.id);
    assert.equal(creds.label, "creds-test");
    assert.equal(creds.tokenServiceUrl, "https://testnet.token-service.neozip.io");
    assert.equal(creds.recipientEmail, "user@example.com");
    assert.equal(creds.tokenServiceAccessToken, "connect-token");
    assert.equal(creds.walletKey, "c".repeat(64));
  });

  it("ignores MCP env overrides for credential resolution", () => {
    process.env.NEOZIP_RECIPIENT_EMAIL = "env-only@example.com";
    process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN = "env-only-token";
    process.env.NEOZIP_WALLET_PASSKEY = "d".repeat(64);

    const creds = readConnectionCredentials();
    assert.equal(creds.recipientEmail, "user@example.com");
    assert.equal(creds.tokenServiceAccessToken, "connect-token");
    assert.equal(creds.walletKey, "c".repeat(64));

    delete process.env.NEOZIP_RECIPIENT_EMAIL;
    delete process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN;
    delete process.env.NEOZIP_WALLET_PASSKEY;
  });
});
