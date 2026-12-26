import assert from "node:assert/strict";
import {
  formatTokenServiceRequiredMessage,
  isTokenServiceConfigured,
  requireTokenServiceConfigured,
  tokenServiceInfoUrl,
} from "./require-configured.js";
import { isolateNeozipEnv, testConfig, type IsolatedEnv } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "../types/index.js";
import { createConnection, saveAccessToken } from "../connection/core.js";

let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv({ NEOZIP_UNLOCK_PASSPHRASE: "test-connection-passphrase" });
});

afterAll(() => {
  env.restore();
});

describe("token service configuration gate", () => {
  afterEach(() => {
    delete process.env.NEOZIP_TOKEN_SERVICE_INFO_URL;
  });

  it("is not configured with empty config and no profile", () => {
    assert.equal(isTokenServiceConfigured(testConfig<NeoZipMcpConfig>("mcp")), false);
  });

  it("is not configured from config recipient email alone", () => {
    assert.equal(
      isTokenServiceConfigured(testConfig<NeoZipMcpConfig>("mcp", { recipientEmail: "user@example.com" })),
      false
    );
  });

  it("is not configured from config access token alone", () => {
    assert.equal(
      isTokenServiceConfigured(testConfig<NeoZipMcpConfig>("mcp", { tokenServiceAccessToken: "tok-abc" })),
      false
    );
  });

  it("requireTokenServiceConfigured returns standard message", () => {
    const msg = requireTokenServiceConfigured("Timestamped archives", testConfig<NeoZipMcpConfig>("mcp"));
    assert.ok(msg);
    assert.match(msg, /requires neozip-connect setup/);
    assert.match(msg, /neozip-connect/);
    assert.match(msg, /More information:/);
  });

  it("is configured when connect has verified email and access token", () => {
    const conn = createConnection({ label: "gate" });
    saveAccessToken(conn.id, "gate-token", "gate@example.com");
    assert.equal(isTokenServiceConfigured(testConfig<NeoZipMcpConfig>("mcp")), true);
  });

  it("formatTokenServiceRequiredMessage includes ability label", () => {
    const msg = formatTokenServiceRequiredMessage("stamp", testConfig<NeoZipMcpConfig>("mcp"));
    assert.match(msg, /^stamp requires/);
  });

  it("tokenServiceInfoUrl honors NEOZIP_TOKEN_SERVICE_INFO_URL", () => {
    process.env.NEOZIP_TOKEN_SERVICE_INFO_URL = "https://example.com/token-service-docs";
    assert.equal(
      tokenServiceInfoUrl(testConfig<NeoZipMcpConfig>("mcp")),
      "https://example.com/token-service-docs"
    );
  });

  it("tokenServiceInfoUrl defaults to service /info path", () => {
    delete process.env.NEOZIP_TOKEN_SERVICE_INFO_URL;
    const url = tokenServiceInfoUrl(
      testConfig<NeoZipMcpConfig>("mcp", { tokenServiceUrl: "https://testnet.token-service.neozip.io/" })
    );
    assert.equal(url, "https://testnet.token-service.neozip.io/info");
  });
});
