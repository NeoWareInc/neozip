import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import { encryptJson } from "../account/profile-crypto.js";

const profileId = "11111111-1111-4111-8111-111111111111";

let env: IsolatedEnv;
let migrateFromMcpProfileStore: typeof import("./migrate.js").migrateFromMcpProfileStore;
let getActiveConnection: typeof import("./store.js").getActiveConnection;
let readActiveConnectionSecrets: typeof import("./store.js").readActiveConnectionSecrets;

function writeLegacyFixture(legacyDir: string): void {
  mkdirSync(join(legacyDir, "secrets"), { recursive: true });
  writeFileSync(
    join(legacyDir, "profiles.json"),
    JSON.stringify(
      {
        version: 1,
        profiles: [
          {
            id: profileId,
            label: "legacy",
            tokenServiceUrl: "https://testnet.token-service.neozip.io",
            email: "legacy@example.com",
            emailVerified: true,
            evmAddress: "0x1111111111111111111111111111111111111111",
            walletId: 1,
            linkId: 2,
            identityKeyId: 3,
            x25519Fingerprint: "abcd…wxyz",
            createdAt: "2024-01-01T00:00:00.000Z",
            updatedAt: "2024-01-02T00:00:00.000Z",
          },
        ],
      },
      null,
      2
    )
  );
  writeFileSync(
    join(legacyDir, "active.json"),
    JSON.stringify({ profileId }, null, 2)
  );
  writeFileSync(
    join(legacyDir, "secrets", `${profileId}.json.enc`),
    encryptJson({
      accessToken: "legacy-bearer-token",
      evmPrivateKey: "c".repeat(64),
      accessTokenObtainedAt: 123,
    })
  );
}

beforeAll(async () => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "legacy-migrate-passphrase" });
  writeLegacyFixture(process.env.NEOZIP_MCP_PROFILE_DIR!);
  // legacy-profile-reader.ts reads NEOZIP_MCP_PROFILE_DIR at import time.
  vi.resetModules();
  ({ migrateFromMcpProfileStore } = await import("./migrate.js"));
  ({ getActiveConnection, readActiveConnectionSecrets } = await import("./store.js"));
});

afterAll(() => {
  env.restore();
});

describe("connection/migrate", () => {
  it("imports legacy ~/.neozip/mcp profiles into connection store", () => {
    const out = migrateFromMcpProfileStore();
    assert.equal(out.migrated, 1);
    assert.ok(out.activeConnectionId);

    const active = getActiveConnection()!;
    assert.equal(active.email, "legacy@example.com");
    assert.equal(active.emailVerifiedAt, "2024-01-02T00:00:00.000Z");
    assert.equal(active.walletId, 1);
    assert.equal(active.identityKeyId, 3);

    const secrets = readActiveConnectionSecrets()!;
    assert.equal(secrets.accessToken, "legacy-bearer-token");
    assert.equal(secrets.evmPrivateKeyHex, "c".repeat(64));
  });
});
