import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import {
  connectRegister,
  connectVerify,
  connectSelect,
  connectRename,
  connectStatus,
} from "./onboarding.js";
import { createConnection, getActiveConnectionId, getActiveConnection } from "./store.js";

const originalFetch = globalThis.fetch;
let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({
    NEOZIP_UNLOCK_PASSPHRASE: "cli-polish-passphrase",
    TOKEN_SERVICE_URL: "https://testnet.token-service.neozip.io",
  });
  globalThis.fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/crypto/coordinator-config")) {
      return new Response(
        JSON.stringify({ cryptoRequirePhoneVerified: false, walletGatedIdentityKey: false }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/auth/register") && init?.method === "POST") {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/auth/verify-email-code") && init?.method === "POST") {
      return new Response(
        JSON.stringify({
          success: true,
          accessToken: "bearer-from-code",
          email: "user@example.com",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/auth/exchange-token") && init?.method === "POST") {
      return new Response(
        JSON.stringify({
          success: true,
          accessToken: "bearer-from-magic",
          email: "magic@example.com",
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

describe("connection/onboarding cli polish", () => {
  it("register --resend returns awaiting_code", async () => {
    await connectRegister({ email: "user@example.com" });
    const resend = await connectRegister({
      email: "user@example.com",
      resend: true,
    });
    assert.equal(resend.phase, "awaiting_code");
    assert.match(resend.message ?? "", /re-sent/i);
  });

  it("verify accepts magic link URL with email and code", async () => {
    await connectRegister({ email: "user@example.com" });
    const ver = await connectVerify({
      magicToken:
        "https://testnet.token-service.neozip.io/auth/verify-link?email=user@example.com&code=123456",
    });
    assert.equal(ver.success, true);
    assert.equal(ver.phase, "no_wallet");
  });

  it("verify accepts opaque magic token via exchange-token", async () => {
    await connectRegister({ email: "magic@example.com" });
    const ver = await connectVerify({ magicToken: "opaque-token-value" });
    assert.equal(ver.success, true);
    assert.equal(getActiveConnection()?.email, "magic@example.com");
  });

  it("select and rename update active connection metadata", async () => {
    const first = createConnection({ label: "first", tokenServiceUrl: process.env.TOKEN_SERVICE_URL });
    const second = createConnection({ label: "second", tokenServiceUrl: process.env.TOKEN_SERVICE_URL });

    const selected = connectSelect({ connectionId: second.id });
    assert.equal(selected.success, true);
    assert.equal(getActiveConnectionId(), second.id);

    const renamed = connectRename({ connectionId: first.id, label: "renamed-first" });
    assert.equal(renamed.success, true);
    assert.match(renamed.message ?? "", /renamed-first/i);
  });

  it("status --verbose includes account details", async () => {
    createConnection({ label: "verbose-test", tokenServiceUrl: process.env.TOKEN_SERVICE_URL });
    const status = await connectStatus({ verbose: true });
    assert.ok(status.accounts);
    assert.ok(status.accounts!.length >= 1);
    assert.equal(status.accounts!.some((a) => a.label === "verbose-test"), true);
  });
});
