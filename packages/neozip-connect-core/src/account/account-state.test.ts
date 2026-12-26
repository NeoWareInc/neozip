import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import {
  createProfile,
  saveAccessToken,
  saveEvmWallet,
  saveWalletLink,
  saveIdentityProvision,
} from "./profile-store.js";
import { computeAccountPhase, buildAccountStatusReport } from "./account-state.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-unlock-passphrase-for-mcp-tests" });
});

afterAll(() => {
  env.restore();
});

describe("account-state", () => {
  it("progresses phases through ready", async () => {
    assert.equal(computeAccountPhase(), "no_profile");

    const profile = createProfile({ label: "flow" });
    assert.equal(computeAccountPhase(), "email_unverified");

    saveAccessToken(profile.id, "bearer-token-value", "flow@example.com");
    assert.equal(computeAccountPhase(), "no_wallet");

    saveEvmWallet(profile.id, "1".repeat(64), "0xdef0000000000000000000000000000000000002");
    assert.equal(computeAccountPhase(), "wallet_unlinked");

    saveWalletLink(profile.id, 1, 2, "0xdef0000000000000000000000000000000000002");
    assert.equal(computeAccountPhase(), "identity_missing");

    saveIdentityProvision(profile.id, 9, Buffer.alloc(44).toString("base64"));
    assert.equal(computeAccountPhase(), "ready");

    const report = await buildAccountStatusReport({ probeTokenService: false });
    const out = JSON.stringify(report);
    assert.ok(!out.includes("bearer-token-value"));
    assert.ok(!out.includes("1".repeat(64)));
    assert.equal(report.phase, "ready");
    assert.deepEqual(report.nextSteps, ["account_logout"]);
  });
});
