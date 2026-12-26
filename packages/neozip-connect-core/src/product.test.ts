import assert from "node:assert/strict";
import { configureConnectCore, resetConnectCoreOptions, tokenServiceUrlFromEnv } from "./product.js";
import { nextConnectCommand } from "./connection/phase.js";
import { formatTokenReauthGuidance } from "./connection/token-auth.js";
import { coordinatorBaseUrl } from "./connection/coordinator.js";

const CLI = {
  product: "cli" as const,
  commandName: "neozip connect",
  allowTokenServiceUrlEnv: false,
};

describe("product adapter", () => {
  const savedUrl = process.env.TOKEN_SERVICE_URL;

  afterEach(() => {
    resetConnectCoreOptions();
    if (savedUrl === undefined) delete process.env.TOKEN_SERVICE_URL;
    else process.env.TOKEN_SERVICE_URL = savedUrl;
  });

  it("uses the configured command name in next steps", () => {
    configureConnectCore(CLI);
    assert.equal(nextConnectCommand("wallet_unlinked"), "neozip connect finish");
    resetConnectCoreOptions();
    assert.equal(nextConnectCommand("wallet_unlinked"), "neozip-connect finish");
  });

  it("points CLI re-auth at refresh and MCP re-auth at register/verify", () => {
    configureConnectCore(CLI);
    assert.match(
      formatTokenReauthGuidance("User@Example.com"),
      /neozip connect refresh --email user@example\.com --code 123456/
    );
    resetConnectCoreOptions();
    const mcp = formatTokenReauthGuidance("user@example.com");
    assert.match(mcp, /neozip-connect register --email user@example\.com --resend/);
    assert.doesNotMatch(mcp, /refresh/);
  });

  it("honors TOKEN_SERVICE_URL only when the product allows it", () => {
    process.env.TOKEN_SERVICE_URL = "https://ts.example.test";
    assert.equal(tokenServiceUrlFromEnv(), "https://ts.example.test");
    assert.equal(coordinatorBaseUrl(), "https://ts.example.test");

    configureConnectCore(CLI);
    assert.equal(tokenServiceUrlFromEnv(), undefined);
    assert.throws(() => coordinatorBaseUrl(), /Token Service URL is required/);
  });
});
