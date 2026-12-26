import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import { encryptSecrets } from "../connection/core.js";
import {
  resolveCapabilities,
  isAutoCapabilitiesMode,
  isConnectReadyForAutoCapabilities,
} from "./capabilities.js";

let env: IsolatedEnv;
let testDir: string;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "capabilities-test-passphrase" });
  testDir = process.env.NEOZIP_CONNECTION_DIR!;
});

afterAll(() => {
  env.restore();
});

const connectionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const origin = "https://testnet.token-service.neozip.io";
const now = "2025-06-01T12:00:00.000Z";

function writeReadyConnection(options?: { expired?: boolean }) {
  mkdirSync(join(testDir, "connections", connectionId), { recursive: true, mode: 0o700 });
  writeFileSync(
    join(testDir, "connections", connectionId, "public.json"),
    JSON.stringify(
      {
        id: connectionId,
        label: "auto-ready",
        tokenServiceOrigin: origin,
        email: "ready@example.com",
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
      },
      null,
      2
    ) + "\n",
    { mode: 0o600 }
  );
  writeFileSync(
    join(testDir, "connections", connectionId, "secrets.enc"),
    encryptSecrets({
      accessToken: "ready-bearer-token",
      accessTokenObtainedAt: 1_700_000_000_000,
      accessTokenExpiresAt: options?.expired ? Date.now() - 60_000 : null,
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

function clearConnectionStore() {
  rmSync(join(testDir, "connections"), { recursive: true, force: true });
  rmSync(join(testDir, "manifest.json"), { force: true });
}

describe("config/capabilities", () => {
  it("treats unset and auto as auto mode", () => {
    assert.equal(isAutoCapabilitiesMode(undefined), true);
    assert.equal(isAutoCapabilitiesMode(""), true);
    assert.equal(isAutoCapabilitiesMode("auto"), true);
    assert.equal(isAutoCapabilitiesMode("AUTO"), true);
    assert.equal(isAutoCapabilitiesMode("zip,readonly"), false);
  });

  it("auto resolves to zip,readonly when connect is not ready", () => {
    clearConnectionStore();
    const resolved = resolveCapabilities(undefined);
    assert.deepEqual(resolved.capabilities, ["zip", "readonly"]);
    assert.equal(resolved.mode, "auto");
    assert.equal(isConnectReadyForAutoCapabilities(), false);
  });

  it("auto resolves to zip,blockchain,readonly when connect is ready", () => {
    writeReadyConnection();
    const resolved = resolveCapabilities("auto");
    assert.deepEqual(resolved.capabilities, ["zip", "blockchain", "readonly"]);
    assert.equal(resolved.mode, "auto");
    assert.equal(isConnectReadyForAutoCapabilities(), true);
  });

  it("auto resolves to zip,readonly when token is expired", () => {
    writeReadyConnection({ expired: true });
    const resolved = resolveCapabilities("auto");
    assert.deepEqual(resolved.capabilities, ["zip", "readonly"]);
    assert.equal(isConnectReadyForAutoCapabilities(), false);
  });

  it("explicit capability lists are unchanged", () => {
    writeReadyConnection();
    const resolved = resolveCapabilities("zip,blockchain,readonly");
    assert.deepEqual(resolved.capabilities, ["zip", "blockchain", "readonly"]);
    assert.equal(resolved.mode, "explicit");
  });

  it("explicit zip-only stays zip-only even when connect is ready", () => {
    writeReadyConnection();
    const resolved = resolveCapabilities("zip");
    assert.deepEqual(resolved.capabilities, ["zip"]);
    assert.equal(resolved.mode, "explicit");
  });
});
