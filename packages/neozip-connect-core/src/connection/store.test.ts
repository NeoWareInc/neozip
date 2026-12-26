import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import {
  createConnection,
  readConnectionSecrets,
  saveAccessToken,
  saveEvmWallet,
  applyActiveConnectionToEnv,
  getActiveConnection,
  logoutConnection,
  deleteConnection,
  listConnections,
  selectConnection,
} from "./store.js";
import { computeConnectionPhase } from "./phase.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-connection-passphrase" });
});

afterAll(() => {
  env.restore();
});

describe("connection/store", () => {
  it("encrypts secrets and keeps tokens out of public.json", () => {
    const conn = createConnection({ label: "store-test" });
    const token = "eyJ.test.token";
    saveAccessToken(conn.id, token, "store@example.com");
    saveEvmWallet(conn.id, "a".repeat(64), "0xabc0000000000000000000000000000000000001");

    const publicMeta = getActiveConnection()!;
    const serialized = JSON.stringify(publicMeta);
    assert.ok(!serialized.includes(token));
    assert.ok(!serialized.includes("a".repeat(64)));

    const secrets = readConnectionSecrets(conn.id)!;
    assert.equal(secrets.accessToken, token);
    assert.equal(secrets.evmPrivateKeyHex, "a".repeat(64));
  });

  it("logout clears secrets", () => {
    const conn = createConnection({ label: "logout" });
    saveAccessToken(conn.id, "clear-me", "logout@example.com");
    logoutConnection(conn.id);
    const secrets = readConnectionSecrets(conn.id)!;
    assert.equal(secrets.accessToken, null);
    assert.equal(computeConnectionPhase(), "no_profile");
  });

  it("applyActiveConnectionToEnv merges when env unset", () => {
    const conn = createConnection({ label: "env" });
    saveAccessToken(conn.id, "env-token", "env@example.com");
    saveEvmWallet(conn.id, "b".repeat(64), "0x2222222222222222222222222222222222222222");
    delete process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN;
    delete process.env.NEOZIP_WALLET_PASSKEY;
    delete process.env.NEOZIP_RECIPIENT_EMAIL;
    const applied = applyActiveConnectionToEnv();
    assert.equal(applied.applied, true);
    assert.equal(process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN, "env-token");
    assert.equal(process.env.NEOZIP_WALLET_PASSKEY, "b".repeat(64));
    assert.equal(process.env.NEOZIP_RECIPIENT_EMAIL, "env@example.com");
  });

  it("deleteConnection removes account and promotes next active", () => {
    for (const existing of listConnections()) {
      deleteConnection(existing.id);
    }

    const first = createConnection({
      label: "first",
      tokenServiceUrl: "https://testnet.token-service.neozip.io",
    });
    saveAccessToken(first.id, "first-token", "first@example.com");
    const second = createConnection({
      label: "second",
      tokenServiceUrl: "https://testnet.token-service.neozip.io",
    });
    saveAccessToken(second.id, "second-token", "second@example.com");
    selectConnection(first.id);

    const deleted = deleteConnection(first.id);
    assert.equal(deleted.label, "first");
    assert.equal(deleted.newActiveConnectionId, second.id);
    assert.equal(listConnections().length, 1);
    assert.equal(getActiveConnection()?.id, second.id);
    assert.equal(readConnectionSecrets(first.id), null);
  });
});
