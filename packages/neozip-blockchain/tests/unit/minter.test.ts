/**
 * Tests for ZipkitMinter
 */

import { ZipkitMinter, validatePrivateKey } from '../../src/core/ZipkitMinter';
import type { TokenMetadata } from '../../src/types';

describe('ZipkitMinter Utilities', () => {
  describe('validatePrivateKey', () => {
    it('should return true for valid private key', () => {
      // A valid Ethereum private key (test key - never use in production)
      const validKey = '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      expect(validatePrivateKey(validKey)).toBe(true);
    });

    it('should return false for invalid private key', () => {
      expect(validatePrivateKey('not-a-key')).toBe(false);
      expect(validatePrivateKey('')).toBe(false);
      expect(validatePrivateKey('0x123')).toBe(false);
    });

    it('should return true for private key without 0x prefix', () => {
      const validKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      expect(validatePrivateKey(validKey)).toBe(true);
    });
  });
});

describe('ZipkitMinter.createTokenMetadata', () => {
  it('records an ISO mintedAt and the owner (AppNote §8.4)', () => {
    const minter = new ZipkitMinter('ab'.repeat(32), {
      network: 'base-sepolia',
      walletPrivateKey: `0x${'11'.repeat(32)}`,
    } as never);
    const meta = (
      minter as unknown as { createTokenMetadata(id: string, tx: string): TokenMetadata }
    ).createTokenMetadata('7', '0xabc');
    expect(meta.mintedAt).toBe(new Date(meta.mintedAt!).toISOString());
    expect(meta.owner).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });
});
