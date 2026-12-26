import assert from "node:assert/strict";
import { testConfig } from "neozip-test-kit";
import { fetchCryptoSelf } from "./crypto-self.js";
import type { ConnectionConfig } from "../product.js";

describe("fetchCryptoSelf", () => {
  const originalFetch = globalThis.fetch;

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns error when access token is missing", async () => {
    const result = await fetchCryptoSelf(testConfig<ConnectionConfig>("connection"));
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN/);
    }
  });

  it("parses successful /crypto/self response", async () => {
    const spki = Buffer.concat([
      Buffer.from("302a300506032b656e032100", "hex"),
      Buffer.alloc(32, 0xcc),
    ]);

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          userId: 1,
          email: "user@example.com",
          phoneE164: null,
          phoneVerified: false,
          crypto: {
            walletId: 42,
            identityKeyId: 7,
            evmAddress: "0x1234567890123456789012345678901234567890",
            x25519PublicKey: spki.toString("base64"),
            cryptoProvisionedAt: "2026-01-01T00:00:00Z",
            recipientSuites: ["ecies-x25519-aes256gcm"],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const result = await fetchCryptoSelf(
      testConfig<ConnectionConfig>("connection", {
        tokenServiceAccessToken: "test-bearer",
        tokenServiceUrl: "https://ts.test",
      })
    );
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.walletId, 42);
      assert.equal(result.data.identityKeyId, 7);
      assert.equal(result.data.email, "user@example.com");
      assert.deepEqual(result.data.recipientSuites, [
        "ecies-x25519-aes256gcm",
      ]);
    }
  });

  it("returns hint on 404", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: "Identity key not found",
          hint: "Complete wallet setup",
        }),
        { status: 404, headers: { "content-type": "application/json" } }
      );

    const result = await fetchCryptoSelf(
      testConfig<ConnectionConfig>("connection", { tokenServiceAccessToken: "tok" })
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 404);
      assert.equal(result.hint, "Complete wallet setup");
    }
  });
});
