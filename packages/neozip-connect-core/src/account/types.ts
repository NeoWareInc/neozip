export type AccountPhase =
  | "no_profile"
  | "email_unverified"
  | "no_wallet"
  | "wallet_unlinked"
  | "identity_missing"
  | "ready"
  | "degraded";

export interface ProfilePublicMeta {
  id: string;
  label: string;
  tokenServiceUrl: string;
  email: string | null;
  emailVerified: boolean;
  evmAddress: string | null;
  walletId: number | null;
  linkId: number | null;
  identityKeyId: number | null;
  x25519Fingerprint: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileSecrets {
  accessToken: string | null;
  evmPrivateKey: string | null;
  accessTokenObtainedAt: number | null;
  accessTokenExpiresAt: number | null;
}

export interface ProfilesFile {
  version: 1;
  profiles: ProfilePublicMeta[];
}

export interface ActiveFile {
  profileId: string | null;
}

export interface AccountStatusReport {
  success: true;
  phase: AccountPhase;
  activeProfileId: string | null;
  profile: ProfilePublicMeta | null;
  tokenServiceReachable: boolean | null;
  tokenServiceUrl: string;
  tokenExpiresAt: number | null;
  tokenExpired: boolean;
  /** Resolved default chain for -b / -ts / mint (clamped to this Token Service). */
  network: string | null;
  chainId: number | null;
  membership?: {
    required: boolean;
    active: boolean;
    status: string;
    expiresAt: string | null;
    amountUsd: number;
    checkoutAvailable: boolean;
  };
  nextSteps: string[];
  reloadRequired: boolean;
  message?: string;
}
