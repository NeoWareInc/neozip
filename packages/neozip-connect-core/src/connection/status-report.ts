import { computeConnectionPhaseForId } from "./phase.js";
import {
  getActiveConnectionId,
  getConnectionDir,
  listConnections,
  readConnectionSecrets,
} from "./store.js";
import { isAccessTokenExpired } from "./token-auth.js";
import type { ConnectionPhase, ConnectionPublicMeta } from "./types.js";
import { formatNetworkLabel, networkForConnectionOrigin } from "./cli-prefs.js";
import { connectCommand } from "../product.js";

export interface ConnectCliAccountDetails {
  id: string;
  label: string;
  email: string | null;
  tokenServiceOrigin: string;
  defaultNetwork: string | null;
  phase: ConnectionPhase;
  active: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  phoneE164: string | null;
  onboardingComplete: boolean;
  onboardingExitToApp: boolean;
  identitySetupDeferralReason: string | null;
  evmAddress: string | null;
  hasBearerToken: boolean;
  hasWalletKey: boolean;
  accessTokenExpiresAt: number | null;
  accessTokenExpired: boolean;
}

export function buildAccountDetails(
  meta: ConnectionPublicMeta,
  activeId: string | null
): ConnectCliAccountDetails {
  const secrets = readConnectionSecrets(meta.id);
  return {
    id: meta.id,
    label: meta.label,
    email: meta.email,
    tokenServiceOrigin: meta.tokenServiceOrigin,
    defaultNetwork: meta.defaultNetwork ?? null,
    phase: computeConnectionPhaseForId(meta.id),
    active: meta.id === activeId,
    emailVerified: meta.emailVerified,
    phoneVerified: meta.phoneVerifiedAt != null,
    phoneE164: meta.phoneE164 ?? null,
    onboardingComplete: meta.onboardingCompleteAt != null,
    onboardingExitToApp: meta.onboardingExitToAppAt != null,
    identitySetupDeferralReason: meta.identitySetupDeferralReason ?? null,
    evmAddress: meta.evmAddress,
    hasBearerToken: Boolean(secrets?.accessToken),
    hasWalletKey: Boolean(secrets?.evmPrivateKeyHex),
    accessTokenExpiresAt: secrets?.accessTokenExpiresAt ?? null,
    accessTokenExpired: Boolean(secrets?.accessToken) && isAccessTokenExpired(secrets),
  };
}

export function buildAllAccountDetails(): ConnectCliAccountDetails[] {
  const activeId = getActiveConnectionId();
  return listConnections().map((meta) => buildAccountDetails(meta, activeId));
}

export function formatVerboseStatusText(details: ConnectCliAccountDetails[]): string {
  if (details.length === 0) {
    return `Connection store: ${getConnectionDir()}\nNo saved accounts.`;
  }

  const lines = [
    `Connection store: ${getConnectionDir()}`,
    `Accounts (${details.length}):`,
  ];

  for (const account of details) {
    lines.push(
      `  • ${account.label}${account.active ? " [active]" : ""} (${account.id})`,
      `    Email: ${account.email ?? "none"} · Phase: ${account.phase}`,
      `    Token Service: ${account.tokenServiceOrigin}`,
      `    Network: ${formatNetworkLabel(
        networkForConnectionOrigin(
          account.tokenServiceOrigin,
          account.defaultNetwork ?? undefined
        )
      )}`,
      `    Phone: ${account.phoneVerified ? account.phoneE164 ?? "verified" : account.phoneE164 ?? "none"}`,
      `    Onboarding: ${account.onboardingComplete ? "complete" : "incomplete"}${
        account.onboardingExitToApp ? " · basic mode" : ""
      }${account.identitySetupDeferralReason ? ` · deferred (${account.identitySetupDeferralReason})` : ""}`,
      `    Wallet: ${account.evmAddress ?? "none"} · Bearer: ${account.hasBearerToken ? "yes" : "no"} · Key: ${account.hasWalletKey ? "yes" : "no"}`,
      `    Access token: ${
        account.accessTokenExpired
          ? `EXPIRED — run ${connectCommand()} refresh`
          : account.hasBearerToken
            ? "valid"
            : "none"
      }`
    );
  }

  return lines.join("\n");
}
