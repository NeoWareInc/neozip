import assert from "node:assert/strict";
import { isPhoneVerified, validatePhoneE164 } from "./phone.js";
import type { ConnectionPublicMeta } from "./types.js";

const baseMeta = (): ConnectionPublicMeta => ({
  id: "test-id",
  label: "test",
  tokenServiceOrigin: "https://testnet.token-service.neozip.io",
  email: "user@example.com",
  emailVerified: true,
  emailVerifiedAt: "2025-01-01T00:00:00.000Z",
  evmAddress: null,
  walletId: null,
  linkId: null,
  identityKeyId: null,
  x25519PublicKeySpkiB64: null,
  x25519Fingerprint: null,
  onboardingCompleteAt: null,
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
});

describe("connection/phone", () => {
  it("isPhoneVerified is true when phoneVerifiedAt is set", () => {
    assert.equal(isPhoneVerified({ ...baseMeta(), phoneVerifiedAt: "2025-01-02T00:00:00.000Z" }), true);
    assert.equal(isPhoneVerified(baseMeta()), false);
  });

  it("validatePhoneE164 accepts E.164 numbers", () => {
    assert.doesNotThrow(() => validatePhoneE164("+14155551234"));
  });

  it("validatePhoneE164 rejects invalid numbers", () => {
    assert.throws(() => validatePhoneE164("4155551234"), /E\.164/);
    assert.throws(() => validatePhoneE164("+1"), /E\.164/);
  });
});
