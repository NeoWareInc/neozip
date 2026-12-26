import assert from "node:assert/strict";
import { buildIdentityStatusReport } from "./identity-status.js";
import { isolateNeozipEnv, testConfig, type IsolatedEnv } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "../types/index.js";


let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv();
});

afterAll(() => {
  env.restore();
});

describe("identity_status", () => {
  it("recipientDecryptReady via env hex without network", () => {
    const report = buildIdentityStatusReport(
      testConfig<NeoZipMcpConfig>("mcp", { identityPrivateKeyHex: "b".repeat(64) }),
      { ok: false, status: 0, error: "no token" }
    );
    assert.equal(report.recipientDecryptReady, true);
    assert.equal(report.recipientDecryptPath, "env-hex");
  });

  it("recipientDecryptReady via wallet+token when crypto self ok", () => {
    const report = buildIdentityStatusReport(
      testConfig<NeoZipMcpConfig>("mcp", {
        walletKey: "0x" + "1".repeat(64),
        tokenServiceAccessToken: "tok",
        recipientEmail: "user@example.com",
      }),
      {
        ok: true,
        data: {
          userId: 1,
          email: "user@example.com",
          phoneE164: null,
          phoneVerified: true,
          walletId: 1,
          identityKeyId: 5,
          evmAddress: "0x1234567890123456789012345678901234567890",
          x25519PublicKey: Buffer.concat([
            Buffer.from("302a300506032b656e032100", "hex"),
            Buffer.alloc(32, 0xdd),
          ]).toString("base64"),
          cryptoProvisionedAt: null,
          mlkem768PublicKeyB64: null,
          recipientSuites: ["ecies-x25519-aes256gcm"],
        },
      }
    );
    assert.equal(report.recipientDecryptReady, true);
    assert.equal(report.recipientDecryptPath, "wallet+token");
    assert.equal(report.cryptoSelf.ok, true);
    assert.equal(report.cryptoSelf.identityKeyId, 5);
  });

  it("warns on recipient email mismatch", () => {
    const report = buildIdentityStatusReport(
      testConfig<NeoZipMcpConfig>("mcp", {
        recipientEmail: "other@example.com",
        tokenServiceAccessToken: "tok",
      }),
      {
        ok: true,
        data: {
          userId: 1,
          email: "user@example.com",
          phoneE164: null,
          phoneVerified: false,
          walletId: 1,
          identityKeyId: 1,
          evmAddress: "0x1234567890123456789012345678901234567890",
          x25519PublicKey: Buffer.concat([
            Buffer.from("302a300506032b656e032100", "hex"),
            Buffer.alloc(32, 0x01),
          ]).toString("base64"),
          cryptoProvisionedAt: null,
          mlkem768PublicKeyB64: null,
          recipientSuites: [],
        },
      }
    );
    assert.match(
      report.cryptoSelf.emailMismatchWarning ?? "",
      /does not match/
    );
  });
});
