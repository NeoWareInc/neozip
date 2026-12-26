import assert from "node:assert/strict";
import {
  defaultTokenServiceMenuChoice,
  connectionLabelForOrigin,
  KNOWN_TOKEN_SERVICE_PRESETS,
  normalizeTokenServiceOrigin,
  NEOZIP_TOKEN_SERVICE_DEFAULT_URL,
  NEOZIP_TOKEN_SERVICE_LOCALHOST,
  NEOZIP_TOKEN_SERVICE_PRODUCTION_URL,
  sameTokenServiceOrigin,
  defaultNetworkNameForTokenServiceOrigin,
  supportedNetworkNamesForTokenServiceOrigin,
  isLocalTokenServiceOrigin,
  isProductionTokenServiceOrigin,
  PRODUCTION_TOKEN_SERVICE_CHAIN_ID,
  DEFAULT_TOKEN_SERVICE_CHAIN_ID,
} from "./origin.js";

describe("connection/origin", () => {
  it("strips trailing slashes and normalizes host", () => {
    assert.equal(
      normalizeTokenServiceOrigin("https://TestNet.Token-Service.NeoZip.io/"),
      "https://testnet.token-service.neozip.io"
    );
  });

  it("preserves non-default port", () => {
    assert.equal(
      normalizeTokenServiceOrigin("http://localhost:8787/api/"),
      "http://localhost:8787/api"
    );
  });

  it("sameTokenServiceOrigin compares normalized values", () => {
    assert.equal(
      sameTokenServiceOrigin(
        "https://testnet.token-service.neozip.io/",
        "HTTPS://testnet.token-service.neozip.io"
      ),
      true
    );
  });

  it("defaultTokenServiceMenuChoice defaults to testnet (1)", () => {
    assert.equal(defaultTokenServiceMenuChoice(), "1");
  });

  it("defaultTokenServiceMenuChoice maps explicit URL to preset", () => {
    assert.equal(defaultTokenServiceMenuChoice(NEOZIP_TOKEN_SERVICE_LOCALHOST), "3");
    assert.equal(defaultTokenServiceMenuChoice(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL), "2");
    assert.equal(defaultTokenServiceMenuChoice(NEOZIP_TOKEN_SERVICE_DEFAULT_URL), "1");
  });

  it("defaultTokenServiceMenuChoice uses custom (4) for unknown URL", () => {
    assert.equal(defaultTokenServiceMenuChoice("https://staging.example.com"), "4");
  });

  it("connectionLabelForOrigin uses preset name or URL for custom hosts", () => {
    assert.equal(
      connectionLabelForOrigin(NEOZIP_TOKEN_SERVICE_DEFAULT_URL),
      "NeoZip Testnet"
    );
    assert.equal(
      connectionLabelForOrigin("https://custom.example.com/"),
      "https://custom.example.com"
    );
  });

  it("KNOWN_TOKEN_SERVICE_PRESETS matches interactive menu order", () => {
    assert.equal(KNOWN_TOKEN_SERVICE_PRESETS.length, 3);
    assert.equal(KNOWN_TOKEN_SERVICE_PRESETS[0]!.url, NEOZIP_TOKEN_SERVICE_DEFAULT_URL);
    assert.equal(KNOWN_TOKEN_SERVICE_PRESETS[1]!.url, NEOZIP_TOKEN_SERVICE_PRODUCTION_URL);
    assert.equal(KNOWN_TOKEN_SERVICE_PRESETS[2]!.url, NEOZIP_TOKEN_SERVICE_LOCALHOST);
  });

  it("origin maps production to base-mainnet and testnet to base-sepolia", () => {
    assert.equal(
      defaultNetworkNameForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL),
      "base-mainnet"
    );
    assert.equal(
      defaultNetworkNameForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_DEFAULT_URL),
      "base-sepolia"
    );
    assert.equal(
      defaultNetworkNameForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_LOCALHOST),
      "base-sepolia"
    );
  });

  it("local origin allows sepolia and mainnet; production is mainnet-only", () => {
    assert.deepEqual(
      supportedNetworkNamesForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_LOCALHOST),
      ["base-mainnet", "base-sepolia"]
    );
    assert.deepEqual(
      supportedNetworkNamesForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL),
      ["base-mainnet"]
    );
    assert.deepEqual(
      supportedNetworkNamesForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_DEFAULT_URL),
      ["base-sepolia"]
    );
    assert.equal(isLocalTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_LOCALHOST), true);
    assert.equal(isProductionTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL), true);
    assert.equal(PRODUCTION_TOKEN_SERVICE_CHAIN_ID, 8453);
    assert.equal(DEFAULT_TOKEN_SERVICE_CHAIN_ID, 84532);
  });
});
