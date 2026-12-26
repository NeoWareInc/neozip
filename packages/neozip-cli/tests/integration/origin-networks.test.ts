import {
  checkNetworkForOrigin,
  DEFAULT_TOKEN_SERVICE_CHAIN_ID,
  defaultChainIdForTokenServiceOrigin,
  defaultNetworkNameForTokenServiceOrigin,
  formatMembershipRequiredGuidance,
  isLocalTokenServiceOrigin,
  isProductionTokenServiceOrigin,
  NEOZIP_TOKEN_SERVICE_DEFAULT_URL,
  NEOZIP_TOKEN_SERVICE_LOCALHOST,
  NEOZIP_TOKEN_SERVICE_PRODUCTION_URL,
  PRODUCTION_TOKEN_SERVICE_CHAIN_ID,
  supportedChainIdsForTokenServiceOrigin,
  supportedNetworkNamesForTokenServiceOrigin,
} from '../../src/connection/core';

describe('Token Service origin/chain mapping & membership guidance (replaces test-origin-networks.ts)', () => {
  it('maps default, production, and localhost origins to expected chain IDs and network names', () => {
    expect(DEFAULT_TOKEN_SERVICE_CHAIN_ID).toBe(84532);
    expect(PRODUCTION_TOKEN_SERVICE_CHAIN_ID).toBe(8453);

    expect(defaultChainIdForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL)).toBe(8453);
    expect(defaultNetworkNameForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL)).toBe(
      'base-mainnet',
    );

    expect(defaultChainIdForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_DEFAULT_URL)).toBe(84532);
    expect(defaultNetworkNameForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_DEFAULT_URL)).toBe(
      'base-sepolia',
    );

    expect(defaultChainIdForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_LOCALHOST)).toBe(84532);
  });

  it('classifies local and production Token Service origins', () => {
    expect(isLocalTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_LOCALHOST)).toBe(true);
    expect(isLocalTokenServiceOrigin('http://127.0.0.1:14789')).toBe(true);
    expect(isProductionTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL)).toBe(true);
    expect(isProductionTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_DEFAULT_URL)).toBe(false);
  });

  it('clamps supported chains and network names per origin', () => {
    const localChains = supportedChainIdsForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_LOCALHOST);
    expect(localChains).toContain(8453);
    expect(localChains).toContain(84532);

    expect(supportedChainIdsForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_PRODUCTION_URL)).toEqual([
      8453,
    ]);
    expect(supportedChainIdsForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_DEFAULT_URL)).toEqual([
      84532,
    ]);

    const localNames = supportedNetworkNamesForTokenServiceOrigin(NEOZIP_TOKEN_SERVICE_LOCALHOST);
    expect(localNames).toContain('base-mainnet');
    expect(localNames).toContain('base-sepolia');
  });

  it('accepts valid network/origin combinations and rejects mismatched ones with actionable message', () => {
    const prodSepolia = checkNetworkForOrigin('base-sepolia', NEOZIP_TOKEN_SERVICE_PRODUCTION_URL);
    expect(prodSepolia.ok).toBe(false);
    if (!prodSepolia.ok) {
      expect(prodSepolia.message).toContain('base-mainnet');
    }

    expect(checkNetworkForOrigin('base-mainnet', NEOZIP_TOKEN_SERVICE_PRODUCTION_URL).ok).toBe(
      true,
    );
    expect(checkNetworkForOrigin('base-mainnet', NEOZIP_TOKEN_SERVICE_DEFAULT_URL).ok).toBe(false);
    expect(checkNetworkForOrigin('base-mainnet', NEOZIP_TOKEN_SERVICE_LOCALHOST).ok).toBe(true);
  });

  it('formats 402 membership checkout guidance using the caller origin', () => {
    const localGuidance = formatMembershipRequiredGuidance({
      origin: NEOZIP_TOKEN_SERVICE_LOCALHOST,
      amountUsd: 10,
    });
    expect(localGuidance).toContain(`${NEOZIP_TOKEN_SERVICE_LOCALHOST}/membership/checkout`);
    expect(localGuidance).toContain('neozip connect membership checkout');
    expect(localGuidance).not.toContain('https://token-service.neozip.io/membership/checkout');

    const prodGuidance = formatMembershipRequiredGuidance({
      origin: NEOZIP_TOKEN_SERVICE_PRODUCTION_URL,
    });
    expect(prodGuidance).toContain(`${NEOZIP_TOKEN_SERVICE_PRODUCTION_URL}/membership/checkout`);
  });
});
