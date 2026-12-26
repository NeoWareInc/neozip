import { getTokenServiceUrl, fetchCoordinatorConfig } from "neozip-blockchain/token-service";
import { maskEmail } from "../util/mask.js";
import {
  getActiveProfile,
  getActiveProfileId,
  listProfiles,
  readActiveSecrets,
} from "./profile-store.js";
import { isAccessTokenExpired } from "../connection/token-auth.js";
import { getCliPreferences } from "../connection/cli-prefs.js";
import { fetchMembershipStatus } from "../connection/membership.js";
import { getChainIdByName } from "neozip-blockchain";
import type { AccountPhase, AccountStatusReport } from "./types.js";
import { connectCommand, tokenServiceUrlFromEnv } from "../product.js";

function nextStepsForPhase(phase: AccountPhase): string[] {
  switch (phase) {
    case "no_profile":
      return listProfiles().length > 0
        ? ["account_select", "account_list", "account_create"]
        : ["account_create", "account_list"];
    case "email_unverified":
      return ["account_register_email", "account_verify_email"];
    case "no_wallet":
      return ["account_create_wallet", "account_import_wallet"];
    case "wallet_unlinked":
      return ["account_link_wallet"];
    case "identity_missing":
      return ["account_provision_identity"];
    case "ready":
      return ["account_logout"];
    case "degraded":
      return ["account_status"];
    default:
      return ["account_status"];
  }
}

export function computeAccountPhase(): AccountPhase {
  const profileId = getActiveProfileId();
  if (!profileId) {
    return "no_profile";
  }

  const profile = getActiveProfile();
  const secrets = readActiveSecrets();
  if (!profile || !secrets) return "no_profile";

  if (!secrets.accessToken || !profile.emailVerified) {
    return "email_unverified";
  }
  if (!secrets.evmPrivateKey || !profile.evmAddress) {
    return "no_wallet";
  }
  if (!profile.walletId || profile.linkId == null) {
    return "wallet_unlinked";
  }
  if (!profile.identityKeyId) {
    return "identity_missing";
  }
  return "ready";
}

export async function buildAccountStatusReport(options?: {
  probeTokenService?: boolean;
}): Promise<AccountStatusReport> {
  const profile = getActiveProfile();
  const secrets = readActiveSecrets();
  const phase = computeAccountPhase();
  const tokenExpiresAt = secrets?.accessTokenExpiresAt ?? null;
  const tokenExpired =
    Boolean(secrets?.accessToken) && isAccessTokenExpired(secrets);
  const tokenServiceUrl = getTokenServiceUrl({
    serverUrl: profile?.tokenServiceUrl || tokenServiceUrlFromEnv(),
  });

  let tokenServiceReachable: boolean | null = null;
  if (options?.probeTokenService !== false) {
    try {
      tokenServiceReachable = await fetchCoordinatorConfig(tokenServiceUrl);
    } catch {
      tokenServiceReachable = false;
    }
  }

  const network = getCliPreferences().defaultNetwork;
  const chainId = getChainIdByName(network);

  let membership: AccountStatusReport["membership"];
  const fetched = await fetchMembershipStatus({ tokenServiceUrl });
  if (fetched.ok) membership = fetched.view;

  const nextSteps = nextStepsForPhase(
    tokenServiceReachable === false && phase !== "ready" ? "degraded" : phase
  );
  if (membership?.required && !membership.active) {
    nextSteps.push(`${connectCommand()} membership checkout`);
  }

  const reloadRequired =
    phase === "ready" &&
    Boolean(
      profile &&
        (!process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN ||
          !process.env.NEOZIP_WALLET_PASSKEY)
    );

  return {
    success: true,
    phase: tokenServiceReachable === false && phase !== "ready" ? "degraded" : phase,
    activeProfileId: getActiveProfileId(),
    profile: profile
      ? {
          ...profile,
          email: profile.email ? maskEmail(profile.email) : null,
        }
      : null,
    tokenServiceReachable,
    tokenServiceUrl,
    tokenExpiresAt,
    tokenExpired,
    network,
    chainId: chainId ?? null,
    membership,
    nextSteps,
    reloadRequired,
  };
}
