import {
  applyActiveConnectionToEnv,
  clearConnectionCredentialsFromEnv,
  createConnection,
  getActiveConnection,
  getActiveConnectionId,
  getConnectionDir,
  listConnections,
  logoutConnection,
  readActiveConnectionSecrets,
  readConnectionSecrets,
  saveAccessToken,
  saveEvmWallet,
  saveIdentityProvision,
  savePhoneVerified,
  saveWalletLink,
  selectConnection,
  updateConnection,
} from "../connection/store.js";
import { hasLegacyMcpProfiles, migrateFromMcpProfileStore } from "../connection/migrate.js";
import type {
  ProfilePublicMeta,
  ProfileSecrets,
} from "./types.js";
import { connectCommand } from "../product.js";

export function getMcpProfileDir(): string {
  return getConnectionDir();
}

function ensureMigrated() {
  if (hasLegacyMcpProfiles()) {
    migrateFromMcpProfileStore();
  }
}

function toProfile(meta: ReturnType<typeof getActiveConnection>): ProfilePublicMeta | null {
  if (!meta) return null;
  return {
    id: meta.id,
    label: meta.label,
    tokenServiceUrl: meta.tokenServiceOrigin,
    email: meta.email,
    emailVerified: meta.emailVerified,
    evmAddress: meta.evmAddress,
    walletId: meta.walletId,
    linkId: meta.linkId,
    identityKeyId: meta.identityKeyId,
    x25519Fingerprint: meta.x25519Fingerprint,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
  };
}

function toSecrets(secrets: ReturnType<typeof readActiveConnectionSecrets>): ProfileSecrets | null {
  if (!secrets) return null;
  return {
    accessToken: secrets.accessToken,
    evmPrivateKey: secrets.evmPrivateKeyHex,
    accessTokenObtainedAt: secrets.accessTokenObtainedAt,
    accessTokenExpiresAt: secrets.accessTokenExpiresAt,
  };
}

export function listProfiles(): ProfilePublicMeta[] {
  ensureMigrated();
  return listConnections().map((c) => ({
    id: c.id,
    label: c.label,
    tokenServiceUrl: c.tokenServiceOrigin,
    email: c.email,
    emailVerified: c.emailVerified,
    evmAddress: c.evmAddress,
    walletId: c.walletId,
    linkId: c.linkId,
    identityKeyId: c.identityKeyId,
    x25519Fingerprint: c.x25519Fingerprint,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }));
}

export function getActiveProfileId(): string | null {
  ensureMigrated();
  return getActiveConnectionId();
}

export function getActiveProfile(): ProfilePublicMeta | null {
  ensureMigrated();
  return toProfile(getActiveConnection());
}

export function selectProfile(profileId: string): ProfilePublicMeta {
  ensureMigrated();
  return toProfile(selectConnection(profileId))!;
}

export function createProfile(input: {
  label: string;
  tokenServiceUrl?: string;
}): ProfilePublicMeta {
  ensureMigrated();
  return toProfile(
    createConnection({ label: input.label, tokenServiceUrl: input.tokenServiceUrl })
  )!;
}

export function updateProfile(
  profileId: string,
  patch: Partial<ProfilePublicMeta>
): ProfilePublicMeta {
  ensureMigrated();
  const mapped: Parameters<typeof updateConnection>[1] = { ...patch };
  if (patch.tokenServiceUrl) {
    mapped.tokenServiceOrigin = patch.tokenServiceUrl;
    delete (mapped as { tokenServiceUrl?: string }).tokenServiceUrl;
  }
  return toProfile(updateConnection(profileId, mapped))!;
}

export function removeProfile(_profileId: string, confirm: boolean): void {
  if (!confirm) {
    throw new Error("Set confirm: true to delete the profile and its secrets.");
  }
  throw new Error(
    `Profile removal via account_remove is deprecated. Use ${connectCommand()} logout.`
  );
}

export function readSecrets(profileId: string): ProfileSecrets | null {
  ensureMigrated();
  return toSecrets(readConnectionSecrets(profileId));
}

export function readActiveSecrets(): ProfileSecrets | null {
  ensureMigrated();
  return toSecrets(readActiveConnectionSecrets());
}

export {
  saveAccessToken,
  saveEvmWallet,
  saveWalletLink,
  saveIdentityProvision,
  savePhoneVerified,
};

export function logoutProfile(profileId?: string) {
  ensureMigrated();
  const out = logoutConnection(profileId);
  return { ...out, profileId: out.connectionId };
}

export function clearProfileCredentialsFromEnv(): void {
  clearConnectionCredentialsFromEnv();
}

export function applyActiveProfileToEnv(): {
  applied: boolean;
  profileId: string | null;
} {
  ensureMigrated();
  const out = applyActiveConnectionToEnv();
  return { applied: out.applied, profileId: out.connectionId };
}
