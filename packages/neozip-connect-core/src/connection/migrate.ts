import * as fs from "node:fs";
import * as path from "node:path";
import type { ProfilePublicMeta } from "../account/types.js";
import { encryptSecrets } from "./crypto.js";
import {
  getLegacyActiveProfileId,
  hasLegacyMcpProfiles,
  listLegacyProfiles,
  readLegacySecrets,
} from "./legacy-profile-reader.js";
import {
  createConnection,
  getActiveConnectionId,
  getConnectionDir,
  listConnectionIds,
  selectConnection,
  updateConnection,
} from "./store.js";

export { hasLegacyMcpProfiles };

export function migrateFromMcpProfileStore(): {
  migrated: number;
  skipped: number;
  connectionDir: string;
  activeConnectionId: string | null;
} {
  if (listConnectionIds().length > 0) {
    return {
      migrated: 0,
      skipped: listLegacyProfiles().length,
      connectionDir: getConnectionDir(),
      activeConnectionId: getActiveConnectionId(),
    };
  }

  const profiles = listLegacyProfiles();
  if (profiles.length === 0) {
    return {
      migrated: 0,
      skipped: 0,
      connectionDir: getConnectionDir(),
      activeConnectionId: null,
    };
  }

  const activeLegacyId = getLegacyActiveProfileId();
  let activeConnectionId: string | null = null;
  let migrated = 0;

  for (const profile of profiles) {
    const secrets = readLegacySecrets(profile.id);
    const conn = createConnection({
      label: profile.label,
      tokenServiceUrl: profile.tokenServiceUrl,
    });
    const legacyExtras = profile as ProfilePublicMeta & {
      emailVerifiedAt?: string | null;
      x25519PublicKeySpkiB64?: string | null;
    };
    updateConnection(conn.id, {
      email: profile.email,
      emailVerified: profile.emailVerified,
      emailVerifiedAt:
        legacyExtras.emailVerifiedAt ??
        (profile.emailVerified ? profile.updatedAt : null),
      evmAddress: profile.evmAddress,
      walletId: profile.walletId,
      linkId: profile.linkId,
      identityKeyId: profile.identityKeyId,
      x25519PublicKeySpkiB64: legacyExtras.x25519PublicKeySpkiB64 ?? null,
      x25519Fingerprint: profile.x25519Fingerprint,
      onboardingCompleteAt:
        profile.identityKeyId != null ? profile.updatedAt : null,
    });
    if (secrets) {
      const sp = path.join(
        getConnectionDir(),
        "connections",
        conn.id,
        "secrets.enc"
      );
      fs.writeFileSync(
        sp,
        encryptSecrets({
          accessToken: secrets.accessToken,
          accessTokenObtainedAt: secrets.accessTokenObtainedAt,
          accessTokenExpiresAt: null,
          evmPrivateKeyHex: secrets.evmPrivateKey?.replace(/^0x/i, "") ?? null,
        }),
        { mode: 0o600 }
      );
    }
    if (profile.id === activeLegacyId) {
      selectConnection(conn.id);
      activeConnectionId = conn.id;
    } else if (!activeConnectionId) {
      activeConnectionId = conn.id;
    }
    migrated++;
  }

  if (activeLegacyId && activeConnectionId) {
    selectConnection(activeConnectionId);
  }

  return {
    migrated,
    skipped: 0,
    connectionDir: getConnectionDir(),
    activeConnectionId: getActiveConnectionId(),
  };
}
