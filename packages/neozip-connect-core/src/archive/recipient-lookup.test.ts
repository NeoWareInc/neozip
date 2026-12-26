import assert from "node:assert/strict";
import { testConfig } from "neozip-test-kit";
import { spkiBase64ToRawHex, lookupRecipientByEmail } from "./recipient-lookup.js";
import type { ConnectionConfig } from "../product.js";

const baseConfig = testConfig<ConnectionConfig>("connection", { tokenServiceUrl: "https://example.test" });

describe("spkiBase64ToRawHex", () => {
  it("extracts 32-byte key from 44-byte SPKI DER", () => {
    const spki = Buffer.concat([
      Buffer.from("302a300506032b656e032100", "hex"),
      Buffer.alloc(32, 0xaa),
    ]);
    const hex = spkiBase64ToRawHex(spki.toString("base64"));
    assert.equal(hex.length, 64);
    assert.equal(hex, "aa".repeat(32));
  });
});

describe("lookupRecipientByEmail", () => {
  const originalFetch = globalThis.fetch;

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it("maps Token Service response to ResolvedIdentity", async () => {
    const spki = Buffer.concat([
      Buffer.from("302a300506032b656e032100", "hex"),
      Buffer.alloc(32, 0xbb),
    ]);

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          crypto: {
            evmAddress: "0xabc",
            x25519PublicKey: spki.toString("base64"),
            recipientSuites: ["ecies-x25519-aes256gcm"],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const result = await lookupRecipientByEmail(
      "User@Example.com",
      baseConfig
    );
    assert.equal(result.identity.identity, "user@example.com");
    assert.equal(result.identity.identityType, "zipstamp");
    assert.equal(result.identity.keyFormat, "x25519");
    assert.equal(result.identity.publicKeyHex, "bb".repeat(32));
  });
});
