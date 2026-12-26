import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import { connectRegister, connectVerify } from "./onboarding.js";

const originalFetch = globalThis.fetch;
let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({
    NEOZIP_UNLOCK_PASSPHRASE: "onboarding-test-passphrase",
    TOKEN_SERVICE_URL: "https://testnet.token-service.neozip.io",
  });
  globalThis.fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/crypto/coordinator-config")) {
      return new Response(
        JSON.stringify({
          cryptoRequirePhoneVerified: false,
          walletGatedIdentityKey: true,
          walletEncryptedIdentityKey: {
            wrapFormatVersion: 1,
            wrapKdfInfo: "NeoZip/WalletEncIK/v1",
            wrapAead: "AES-256-GCM",
            wrapKdfSaltLen: 32,
            wrapIvLen: 12,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/auth/register") && init?.method === "POST") {
      return new Response(JSON.stringify({ success: true, message: "sent" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/auth/verify-email-code") && init?.method === "POST") {
      return new Response(
        JSON.stringify({
          success: true,
          accessToken: "mock-bearer-token",
          email: "user@example.com",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  env.restore();
});

describe("connection/onboarding", () => {
  it("register then verify stores bearer without leaking secrets", async () => {
    const reg = await connectRegister({ email: "user@example.com" });
    assert.equal(reg.phase, "awaiting_code");
    assert.equal(reg.success, true);
    assert.ok(!JSON.stringify(reg).includes("mock-bearer-token"));

    const ver = await connectVerify({
      email: "user@example.com",
      code: "123456",
    });
    assert.equal(ver.success, true);
    assert.ok(ver.phase === "no_wallet" || ver.phase === "wallet_unlinked" || ver.phase === "identity_missing");
    assert.ok(!JSON.stringify(ver).includes("mock-bearer-token"));
  });
});
