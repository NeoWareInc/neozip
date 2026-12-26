import type { AccountPhase } from "../account/types.js";
import type { ConnectCliAccountDetails } from "./status-report.js";

/** CLI/MCP onboarding phase (extends account phases with pre-verify states). */
export type ConnectionPhase = AccountPhase | "awaiting_code" | "phone_required";

/** Desktop-only deferral reason — preserved for cross-app file compatibility. */
export type IdentitySetupDeferralReason =
  | "token-service-unreachable"
  | "welcome-without-device-wallet";

export interface ConnectionPublicMeta {
  id: string;
  label: string;
  tokenServiceOrigin: string;
  email: string | null;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  evmAddress: string | null;
  walletId: number | null;
  linkId: number | null;
  identityKeyId: number | null;
  x25519PublicKeySpkiB64: string | null;
  x25519Fingerprint: string | null;
  onboardingCompleteAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Desktop extension — optional phone verification. */
  phoneE164?: string | null;
  phoneVerifiedAt?: string | null;
  /** Desktop extension — user bypassed onboarding to basic mode. */
  onboardingExitToAppAt?: string | null;
  /** Desktop extension — deferred setup reason. */
  identitySetupDeferralReason?: IdentitySetupDeferralReason | null;
  /** CLI on-chain preferences — optional; other apps may ignore. */
  defaultNetwork?: string;
  rpcOverrides?: Record<string, string>;
  gas?: { multiplier?: number; maxPriceGwei?: number };
  debug?: { verbose?: boolean; enabled?: boolean };
}

export interface ConnectionSecrets {
  accessToken: string | null;
  accessTokenObtainedAt: number | null;
  accessTokenExpiresAt: number | null;
  evmPrivateKeyHex: string | null;
}

export interface ConnectionWorkspace {
  connectionIds: string[];
  activeConnectionId: string | null;
}

export interface ConnectionManifest {
  version: 1;
  activeConnectionId: string | null;
  workspaces: Record<string, ConnectionWorkspace>;
}

export interface ConnectCliResult {
  success: boolean;
  phase: ConnectionPhase;
  connectionId?: string | null;
  tokenServiceOrigin?: string;
  nextCommand?: string;
  message?: string;
  accounts?: ConnectCliAccountDetails[];
  membership?: {
    required: boolean;
    active: boolean;
    status: string;
    expiresAt: string | null;
    amountUsd: number;
    checkoutAvailable: boolean;
  };
}
