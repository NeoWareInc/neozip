import assert from "node:assert/strict";
import { shouldRequireAccountAtStartup } from "./startup-account-gate.js";
import { isolateNeozipEnv, testConfig, type IsolatedEnv } from "neozip-test-kit";
import type { NeoZipMcpConfig } from "./types/index.js";

describe("shouldRequireAccountAtStartup", () => {
  let env: IsolatedEnv;

  beforeAll(() => {
    env = isolateNeozipEnv();
  });

  afterAll(() => {
    env.restore();
  });

  it("requires account when account capability is enabled", () => {
    delete process.env.NEOZIP_MCP_REQUIRE_ACCOUNT;
    assert.equal(
      shouldRequireAccountAtStartup(testConfig<NeoZipMcpConfig>("mcp", { capabilities: ["zip", "account"] })),
      true
    );
  });

  it("requires account when blockchain capability is enabled", () => {
    delete process.env.NEOZIP_MCP_REQUIRE_ACCOUNT;
    assert.equal(
      shouldRequireAccountAtStartup(testConfig<NeoZipMcpConfig>("mcp", { capabilities: ["zip", "blockchain"] })),
      true
    );
  });

  it("skips when account capability is off and flag unset", () => {
    delete process.env.NEOZIP_MCP_REQUIRE_ACCOUNT;
    assert.equal(
      shouldRequireAccountAtStartup(testConfig<NeoZipMcpConfig>("mcp", { capabilities: ["zip"] })),
      false
    );
  });

  it("honors NEOZIP_MCP_REQUIRE_ACCOUNT=false", () => {
    process.env.NEOZIP_MCP_REQUIRE_ACCOUNT = "false";
    assert.equal(
      shouldRequireAccountAtStartup(testConfig<NeoZipMcpConfig>("mcp", { capabilities: ["account"] })),
      false
    );
    delete process.env.NEOZIP_MCP_REQUIRE_ACCOUNT;
  });

  it("honors NEOZIP_MCP_REQUIRE_ACCOUNT=true without account capability", () => {
    process.env.NEOZIP_MCP_REQUIRE_ACCOUNT = "true";
    assert.equal(
      shouldRequireAccountAtStartup(testConfig<NeoZipMcpConfig>("mcp", { capabilities: ["zip"] })),
      true
    );
    delete process.env.NEOZIP_MCP_REQUIRE_ACCOUNT;
  });

  it("does not require account when only Token Service env vars are set", () => {
    delete process.env.NEOZIP_MCP_REQUIRE_ACCOUNT;
    assert.equal(
      shouldRequireAccountAtStartup(
        testConfig<NeoZipMcpConfig>("mcp", {
          capabilities: ["zip", "readonly"],
          recipientEmail: "user@example.com",
          tokenServiceUrl: "https://testnet.token-service.neozip.io",
        })
      ),
      false
    );
  });

  it("honors legacy NEOZIP_REQUIRE_ACCOUNT alias", () => {
    delete process.env.NEOZIP_MCP_REQUIRE_ACCOUNT;
    process.env.NEOZIP_REQUIRE_ACCOUNT = "true";
    assert.equal(
      shouldRequireAccountAtStartup(testConfig<NeoZipMcpConfig>("mcp", { capabilities: ["zip"] })),
      true
    );
    delete process.env.NEOZIP_REQUIRE_ACCOUNT;
  });
});
