import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import {
  connectRegister,
  connectVerify,
  connectPhoneRequest,
  connectPhoneVerify,
  connectFinish,
} from "./onboarding.js";
import { readConnectionPublic } from "./store.js";
import { resolveConnectionPhase } from "./phase.js";

const originalFetch = globalThis.fetch;
let env: IsolatedEnv;
let phoneRequired = true;

beforeAll(() => {
  env = isolateNeozipEnv({
    NEOZIP_UNLOCK_PASSPHRASE: "onboarding-phone-passphrase",
    TOKEN_SERVICE_URL: "https://testnet.token-service.neozip.io",
  });
  globalThis.fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/crypto/coordinator-config")) {
      return new Response(
        JSON.stringify({
          cryptoRequirePhoneVerified: phoneRequired,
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
    if (url.endsWith("/auth/phone/request-otp") && init?.method === "POST") {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/auth/phone/verify") && init?.method === "POST") {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  env.restore();
});

describe("connection/onboarding phone", () => {
  it("full phone-required flow", async () => {
    phoneRequired = true;

    const reg = await connectRegister({ email: "user@example.com" });
    assert.equal(reg.phase, "awaiting_code");
    assert.equal(reg.success, true);

    const ver = await connectVerify({ email: "user@example.com", code: "123456" });
    assert.equal(ver.phase, "phone_required");
    assert.equal(ver.success, true);
    assert.equal(await resolveConnectionPhase(), "phone_required");

    const blocked = await connectFinish();
    assert.equal(blocked.phase, "phone_required");
    assert.equal(blocked.success, false);

    const req = await connectPhoneRequest({ phone: "+14155551234" });
    assert.equal(req.success, true);

    const phoneVer = await connectPhoneVerify({ phone: "+14155551234", code: "654321" });
    assert.equal(phoneVer.success, true);
    assert.notEqual(phoneVer.phase, "phone_required");

    const meta = readConnectionPublic(phoneVer.connectionId!)!;
    assert.equal(meta.phoneE164, "+14155551234");
    assert.ok(meta.phoneVerifiedAt);
  });
});
