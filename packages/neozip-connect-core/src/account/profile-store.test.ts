import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import {
  createProfile,
  readSecrets,
  saveAccessToken,
  saveEvmWallet,
  applyActiveProfileToEnv,
  getActiveProfile,
  getActiveProfileId,
  logoutProfile,
  listProfiles,
} from "./profile-store.js";
import { computeAccountPhase } from "./account-state.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-unlock-passphrase-for-mcp-tests" });
});

afterAll(() => {
  env.restore();
});

describe("profile-store", () => {
  it("encrypts secrets and never exposes them via public profile", () => {
    const profile = createProfile({ label: "test" });
    const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test";
    saveAccessToken(profile.id, token, "user@example.com");
    saveEvmWallet(profile.id, "0".repeat(64), "0xabc0000000000000000000000000000000000001");

    const publicMeta = getActiveProfile()!;
    const serialized = JSON.stringify(publicMeta);
    assert.ok(!serialized.includes(token));
    assert.ok(!serialized.includes("0".repeat(64)));

    const secrets = readSecrets(profile.id)!;
    assert.equal(secrets.accessToken, token);
    assert.ok(secrets.evmPrivateKey);
  });

  it("logout clears secrets and deselects active profile", () => {
    const profile = createProfile({ label: "logout-test" });
    saveAccessToken(profile.id, "token-to-clear", "logout@example.com");
    saveEvmWallet(profile.id, "2".repeat(64), "0x1111111111111111111111111111111111111111");
    assert.equal(computeAccountPhase(), "wallet_unlinked");

    logoutProfile(profile.id);
    assert.equal(getActiveProfileId(), null);
    const secrets = readSecrets(profile.id)!;
    assert.equal(secrets.accessToken, null);
    assert.equal(secrets.evmPrivateKey, null);
    assert.equal(computeAccountPhase(), "no_profile");
    const meta = listProfiles().find((p) => p.id === profile.id)!;
    assert.equal(meta.emailVerified, false);
    assert.equal(meta.email, null);
  });

  it("applyActiveProfileToEnv merges when env unset", () => {
    const p = createProfile({ label: "env-merge" });
    saveAccessToken(p.id, "env-merge-token", "merge@example.com");
    saveEvmWallet(p.id, "3".repeat(64), "0x2222222222222222222222222222222222222222");
    delete process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN;
    delete process.env.NEOZIP_WALLET_PASSKEY;
    delete process.env.NEOZIP_RECIPIENT_EMAIL;
    const applied = applyActiveProfileToEnv();
    assert.equal(applied.applied, true);
    assert.ok(process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN);
    assert.ok(process.env.NEOZIP_WALLET_PASSKEY);
    assert.equal(process.env.NEOZIP_RECIPIENT_EMAIL, "merge@example.com");
  });
});
