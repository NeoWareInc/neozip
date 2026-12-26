import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import { encryptSecrets } from "./crypto.js";
import { readConnectionPublic, updateConnection } from "./store.js";
import { computeConnectionPhaseForId } from "./phase.js";

let env: IsolatedEnv;
let testDir: string;

const connectionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const origin = "https://testnet.token-service.neozip.io";
const now = "2025-06-01T12:00:00.000Z";

const desktopPublic = {
  id: connectionId,
  label: "desktop-account",
  tokenServiceOrigin: origin,
  email: "desktop@example.com",
  emailVerified: true,
  emailVerifiedAt: now,
  evmAddress: "0x1111111111111111111111111111111111111111",
  walletId: 10,
  linkId: 20,
  identityKeyId: 30,
  x25519PublicKeySpkiB64: "MCowBQYDK2VuAyEAtestPublicKeySpkiB64==",
  x25519Fingerprint: "abcd…wxyz",
  onboardingCompleteAt: now,
  createdAt: now,
  updatedAt: now,
  phoneE164: "+15551234567",
  phoneVerifiedAt: now,
  onboardingExitToAppAt: null,
  identitySetupDeferralReason: null,
  futureUnknownField: "preserve-me",
};

function writeDesktopFixture() {
  mkdirSync(join(testDir, "connections", connectionId), { recursive: true, mode: 0o700 });
  writeFileSync(
    join(testDir, "connections", connectionId, "public.json"),
    JSON.stringify(desktopPublic, null, 2) + "\n",
    { mode: 0o600 }
  );
  writeFileSync(
    join(testDir, "connections", connectionId, "secrets.enc"),
    encryptSecrets({
      accessToken: "desktop-bearer-token",
      accessTokenObtainedAt: 1_700_000_000_000,
      accessTokenExpiresAt: null,
      evmPrivateKeyHex: "d".repeat(64),
    }),
    { mode: 0o600 }
  );
  writeFileSync(
    join(testDir, "manifest.json"),
    JSON.stringify(
      {
        version: 1,
        activeConnectionId: connectionId,
        workspaces: {
          [origin]: {
            connectionIds: [connectionId],
            activeConnectionId: connectionId,
          },
        },
      },
      null,
      2
    ) + "\n",
    { mode: 0o600 }
  );
}

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "desktop-parity-passphrase" });
  testDir = process.env.NEOZIP_CONNECTION_DIR!;
  writeDesktopFixture();
});

afterAll(() => {
  env.restore();
});

describe("connection/desktop-parity", () => {
  it("reads desktop-shaped public.json as ready", () => {
    assert.equal(computeConnectionPhaseForId(connectionId), "ready");

    const meta = readConnectionPublic(connectionId)!;
    assert.equal(meta.email, "desktop@example.com");
    assert.equal(meta.phoneE164, "+15551234567");
    assert.equal(meta.phoneVerifiedAt, now);
    assert.equal(meta.x25519PublicKeySpkiB64, desktopPublic.x25519PublicKeySpkiB64);
  });

  it("preserves desktop and unknown fields when MCP updates public.json", () => {
    updateConnection(connectionId, { label: "renamed-by-mcp" });

    const raw = JSON.parse(
      readFileSync(join(testDir, "connections", connectionId, "public.json"), "utf8")
    ) as Record<string, unknown>;

    assert.equal(raw.label, "renamed-by-mcp");
    assert.equal(raw.phoneE164, "+15551234567");
    assert.equal(raw.phoneVerifiedAt, now);
    assert.equal(raw.identitySetupDeferralReason, null);
    assert.equal(raw.futureUnknownField, "preserve-me");
    assert.equal(raw.x25519PublicKeySpkiB64, desktopPublic.x25519PublicKeySpkiB64);
  });
});
