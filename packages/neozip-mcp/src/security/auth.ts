import type { NeoZipMcpConfig } from "../types/index.js";

export class AuthGuard {
  private apiKey: string | null;
  private walletKey: string | null;

  constructor(config: NeoZipMcpConfig) {
    this.apiKey = config.apiKey;
    this.walletKey = config.walletKey;
  }

  requireWalletKey(): string {
    if (!this.walletKey) {
      throw new Error(
        "Wallet private key required for blockchain operations. " +
        "Run neozip-connect finish to create and link a wallet."
      );
    }
    return this.walletKey;
  }

  hasWalletKey(): boolean {
    return !!this.walletKey;
  }

  getWalletKey(): string | null {
    return this.walletKey;
  }

  /**
   * Mask a private key for display (show first 6 and last 4 chars)
   */
  static maskKey(key: string): string {
    if (key.length <= 10) return "****";
    return key.slice(0, 6) + "..." + key.slice(-4);
  }
}
