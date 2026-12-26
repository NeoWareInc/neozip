import { formatConnectSetupError, isTokenServiceConfigured } from "../connection/setup-guidance.js";
import {
  getActiveConnection,
  readActiveConnectionSecrets,
} from "../connection/core.js";
import {
  formatTokenReauthGuidance,
  isAccessTokenExpired,
} from "../connection/core.js";
import { ensureFreshTokenServiceToken } from "../connection/core.js";
import type { NeoZipMcpConfig } from "../types/index.js";

export { isTokenServiceConfigured, tokenServiceInfoUrl } from "../connection/setup-guidance.js";

export function formatTokenServiceRequiredMessage(
  ability: string,
  config: NeoZipMcpConfig
): string {
  return formatConnectSetupError(ability, config);
}

export function requireTokenServiceConfigured(
  ability: string,
  config: NeoZipMcpConfig
): string | null {
  const secrets = readActiveConnectionSecrets();
  const meta = getActiveConnection();
  if (secrets?.accessToken?.trim() && isAccessTokenExpired(secrets)) {
    return [
      `${ability} requires a valid Token Service access token.`,
      "",
      formatTokenReauthGuidance(meta?.email),
    ].join("\n");
  }
  if (isTokenServiceConfigured(config)) return null;
  return formatTokenServiceRequiredMessage(ability, config);
}

/**
 * Async Bearer preflight: attempt a silent wallet-signature token renewal for an
 * expired access token, then run the standard {@link requireTokenServiceConfigured}
 * check. Never throws on refresh failure — the sync check still surfaces guidance.
 */
export async function ensureTokenServiceConfigured(
  ability: string,
  config: NeoZipMcpConfig
): Promise<string | null> {
  await ensureFreshTokenServiceToken({
    tokenServiceUrl: config.tokenServiceUrl ?? undefined,
  });
  return requireTokenServiceConfigured(ability, config);
}

export { requireWalletForBlockchain } from "../connection/setup-guidance.js";
