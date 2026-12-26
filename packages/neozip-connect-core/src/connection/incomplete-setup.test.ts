import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import { createConnection, saveAccessToken, selectConnection } from "./store.js";
import { resetConnectionStore } from "./reset.js";
import {
  diagnoseUnrecoverableStore,
  recommendedConnectCommand,
  tryAutoRecoverConnectionStore,
} from "./incomplete-setup.js";

let env: IsolatedEnv;

function corruptSecrets(connectionId: string): void {
  writeFileSync(
    join(process.env.NEOZIP_CONNECTION_DIR!, "connections", connectionId, "secrets.enc"),
    "not-valid-ciphertext",
    { mode: 0o600 }
  );
}

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-connection-passphrase" });
});

afterAll(() => {
  env.restore();
});

describe("incomplete-setup", () => {
  beforeEach(() => {
    resetConnectionStore();
  });

  it("recommendedConnectCommand points to register when not ready", () => {
    assert.match(recommendedConnectCommand(), /neozip-connect register --email/);
  });

  it("diagnoseUnrecoverableStore is null when no connections", () => {
    assert.equal(diagnoseUnrecoverableStore(), null);
  });

  it("diagnoseUnrecoverableStore is null when secrets are readable", () => {
    const conn = createConnection({ label: "ok" });
    saveAccessToken(conn.id, "tok", "ok@example.com");
    assert.equal(diagnoseUnrecoverableStore(), null);
  });

  it("tryAutoRecoverConnectionStore switches to readable account", () => {
    const broken = createConnection({ label: "broken" });
    corruptSecrets(broken.id);
    const good = createConnection({ label: "good" });
    saveAccessToken(good.id, "good-token", "good@example.com");
    selectConnection(broken.id);

    const out = tryAutoRecoverConnectionStore();
    assert.equal(out.recovered, true);
    assert.match(out.message ?? "", /switched/i);
  });

  it("diagnoseUnrecoverableStore when no secrets can be unlocked", () => {
    const locked = createConnection({ label: "locked" });
    corruptSecrets(locked.id);

    const diagnosis = diagnoseUnrecoverableStore();
    assert.ok(diagnosis);
    assert.equal(diagnosis?.kind, "all_secrets_unreadable");
    assert.equal(diagnosis?.connectionCount, 1);
  });
});
