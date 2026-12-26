import assert from "node:assert/strict";
import {
  formatTokenReauthGuidance,
  isAccessTokenExpired,
  parseAccessTokenExpiry,
  tokenServiceAuthErrorMessage,
} from "./token-auth.js";

describe("connection/token-auth", () => {
  it("parseAccessTokenExpiry reads expiresIn seconds", () => {
    const before = Date.now();
    const parsed = parseAccessTokenExpiry({ expiresIn: 3600 });
    const after = Date.now();
    assert.ok(parsed);
    assert.ok(parsed! >= before + 3_600_000);
    assert.ok(parsed! <= after + 3_600_000);
  });

  it("isAccessTokenExpired honors grace window", () => {
    const now = 1_000_000;
    assert.equal(
      isAccessTokenExpired({ accessTokenExpiresAt: now + 30_000 }, now),
      true
    );
    assert.equal(
      isAccessTokenExpired({ accessTokenExpiresAt: now + 120_000 }, now),
      false
    );
    assert.equal(isAccessTokenExpired({ accessTokenExpiresAt: null }, now), false);
  });

  it("tokenServiceAuthErrorMessage guides re-auth on 401", () => {
    const msg = tokenServiceAuthErrorMessage(401, "user@example.com");
    assert.ok(msg);
    assert.match(msg!, /register --email user@example.com --resend/);
    assert.match(formatTokenReauthGuidance(null), /neozip-connect$/m);
  });

  it("tokenServiceAuthErrorMessage guides membership on 402", () => {
    const msg = tokenServiceAuthErrorMessage(402, null, "https://token-service.neozip.io");
    assert.ok(msg);
    assert.match(msg!, /membership checkout/);
  });
});
