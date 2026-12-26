interface Bucket {
  tokens: number;
  lastRefill: number;
}

export class RateLimiter {
  private buckets: Map<string, Bucket> = new Map();
  private defaultLimit: number;
  private blockchainLimit: number;

  private static readonly BLOCKCHAIN_TOOLS = new Set([
    "mint", "verify", "stamp", "upgrade_timestamped", "wallet_info",
    "token_service_register", "token_service_verify",
    "account_register_email", "account_verify_email", "account_create_wallet",
    "account_import_wallet",     "account_link_wallet", "account_provision_identity",
    "account_logout", "account_initialize",
  ]);

  constructor(defaultLimit: number, blockchainLimit: number) {
    this.defaultLimit = defaultLimit;
    this.blockchainLimit = blockchainLimit;
  }

  check(toolName: string): { allowed: boolean; retryAfterMs?: number } {
    const limit = RateLimiter.BLOCKCHAIN_TOOLS.has(toolName)
      ? this.blockchainLimit
      : this.defaultLimit;

    const now = Date.now();
    const intervalMs = 60_000;

    let bucket = this.buckets.get(toolName);
    if (!bucket) {
      bucket = { tokens: limit, lastRefill: now };
      this.buckets.set(toolName, bucket);
    }

    const elapsed = now - bucket.lastRefill;
    if (elapsed >= intervalMs) {
      bucket.tokens = limit;
      bucket.lastRefill = now;
    } else {
      const refill = (elapsed / intervalMs) * limit;
      bucket.tokens = Math.min(limit, bucket.tokens + refill);
      bucket.lastRefill = now;
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true };
    }

    const retryAfterMs = Math.ceil(((1 - bucket.tokens) / limit) * intervalMs);
    return { allowed: false, retryAfterMs };
  }
}
