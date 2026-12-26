import assert from "node:assert/strict";
import {
  extractEmailCodePair,
  normalizeMagicLinkTokenInput,
} from "./magic-link.js";

describe("connection/magic-link", () => {
  it("extractEmailCodePair parses verify-link URLs", () => {
    const pair = extractEmailCodePair(
      "https://token-service.neozip.io/auth/verify-link?email=user%40example.com&code=123456"
    );
    assert.equal(pair.email, "user@example.com");
    assert.equal(pair.code, "123456");
  });

  it("extractEmailCodePair accepts bare 6-digit code", () => {
    assert.deepEqual(extractEmailCodePair("654321"), { code: "654321" });
  });

  it("normalizeMagicLinkTokenInput extracts token query param", () => {
    const token = normalizeMagicLinkTokenInput(
      "https://example.com/verify?token=opaque.jwt.token"
    );
    assert.equal(token, "opaque.jwt.token");
  });
});
