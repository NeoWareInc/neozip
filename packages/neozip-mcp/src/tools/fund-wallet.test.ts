import assert from "node:assert/strict";
import { isolateNeozipEnv, type IsolatedEnv } from "neozip-test-kit";
import {
  evaluateFundingGate,
  isTestnetChain,
  isLowWalletBalance,
  formatLowBalanceFundingHint,
  TESTNET_CHAIN_IDS,
} from "./fund-wallet.js";


let env: IsolatedEnv;

beforeAll(() => {
  env = isolateNeozipEnv();
});

afterAll(() => {
  env.restore();
});

describe("fund_wallet gating", () => {
  it("blocks request when funding is disabled", () => {
    const res = evaluateFundingGate({
      allowFunding: false,
      allowMainnetFunding: false,
      confirm: true,
      chainId: 84532,
    });
    assert.equal(res.allowed, false);
    assert.match(res.message ?? "", /NEOZIP_MCP_ALLOW_FUNDING/);
  });

  it("blocks request when confirm is not set", () => {
    const res = evaluateFundingGate({
      allowFunding: true,
      allowMainnetFunding: false,
      confirm: false,
      chainId: 84532,
    });
    assert.equal(res.allowed, false);
    assert.match(res.message ?? "", /confirm: true/);
  });

  it("blocks request on a non-testnet chain without mainnet override", () => {
    const res = evaluateFundingGate({
      allowFunding: true,
      allowMainnetFunding: false,
      confirm: true,
      chainId: 8453, // Base mainnet
    });
    assert.equal(res.allowed, false);
    assert.match(res.message ?? "", /NEOZIP_MCP_ALLOW_MAINNET_FUNDING/);
  });

  it("allows request on a testnet chain when enabled + confirmed", () => {
    const res = evaluateFundingGate({
      allowFunding: true,
      allowMainnetFunding: false,
      confirm: true,
      chainId: 84532,
    });
    assert.equal(res.allowed, true);
    assert.equal(res.message, undefined);
  });

  it("allows request on a mainnet chain only with explicit override", () => {
    const res = evaluateFundingGate({
      allowFunding: true,
      allowMainnetFunding: true,
      confirm: true,
      chainId: 8453,
    });
    assert.equal(res.allowed, true);
  });

  it("recognizes the documented testnet chain ids", () => {
    assert.equal(isTestnetChain(84532), true);
    assert.equal(isTestnetChain(11155111), true);
    assert.equal(isTestnetChain(421614), true);
    assert.equal(isTestnetChain(8453), false);
    assert.equal(isTestnetChain(42161), false);
    assert.deepEqual([...TESTNET_CHAIN_IDS].sort((a, b) => a - b), [84532, 421614, 11155111]);
  });
});

describe("low-balance helpers", () => {
  it("flags balances below the grant threshold", () => {
    assert.equal(isLowWalletBalance("0"), true);
    assert.equal(isLowWalletBalance("0.0005"), true);
    assert.equal(isLowWalletBalance("0.001"), false);
    assert.equal(isLowWalletBalance("1.5"), false);
    assert.equal(isLowWalletBalance(0.0001), true);
  });

  it("treats unparseable balances as not-low", () => {
    assert.equal(isLowWalletBalance("not-a-number"), false);
  });

  it("hint points at the fund_wallet request action", () => {
    const hint = formatLowBalanceFundingHint();
    assert.match(hint, /fund_wallet/);
    assert.match(hint, /request/);
  });
});
