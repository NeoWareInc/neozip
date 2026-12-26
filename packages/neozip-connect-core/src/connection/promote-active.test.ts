import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import {
  createConnection,
  saveAccessToken,
  saveEvmWallet,
  saveIdentityProvision,
  saveWalletLink,
  selectConnection,
} from "./store.js";
import { promoteReadyActiveConnection } from "./promote-active.js";
import { computeConnectionPhase } from "./phase.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "promote-active-passphrase" });
});

afterAll(() => {
  env.restore();
});

describe("connection/promote-active", () => {
  it("promotes a ready connection when active is incomplete", () => {
    const incomplete = createConnection({
      label: "Local Development",
      tokenServiceUrl: "http://localhost:14789",
    });
    const ready = createConnection({
      label: "NeoZip Testnet",
      tokenServiceUrl: "https://testnet.token-service.neozip.io",
    });
    saveAccessToken(ready.id, "ready-token", "ready@example.com");
    saveEvmWallet(ready.id, "b".repeat(64), `0x${"2".repeat(40)}`);
    saveWalletLink(ready.id, 7, 7, `0x${"2".repeat(40)}`);
    saveIdentityProvision(ready.id, 7, "MCowBQYDK2VuAyEAready=");

    selectConnection(incomplete.id);
    assert.equal(computeConnectionPhase(), "email_unverified");

    const out = promoteReadyActiveConnection({
      preferredTokenServiceOrigin: "https://testnet.token-service.neozip.io",
    });
    assert.equal(out.promoted, true);
    assert.equal(out.connectionId, ready.id);
    assert.equal(computeConnectionPhase(), "ready");
  });
});
