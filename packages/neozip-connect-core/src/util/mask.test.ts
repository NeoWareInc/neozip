import assert from "node:assert/strict";
import { maskEmail, maskPublicKey } from "./mask.js";

describe("mask utilities", () => {
  it("maskEmail hides local part", () => {
    assert.equal(maskEmail("alice@example.com"), "al***@example.com");
  });

  it("maskPublicKey shows short fingerprint", () => {
    const fp = maskPublicKey("aa".repeat(32));
    assert.equal(fp, "aaaaaaaa…");
  });
});
