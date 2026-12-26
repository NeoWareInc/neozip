import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { maskPublicKey } from "../util/mask.js";
import { decryptSecrets, encryptSecrets } from "./crypto.js";
import {
  defaultNetworkNameForTokenServiceOrigin,
  normalizeTokenServiceOrigin,
  resolveTokenServiceOrigin,
} from "./origin.js";
import type {
  ConnectionManifest,
  ConnectionPublicMeta,
  ConnectionSecrets,
  ConnectionWorkspace,
} from "./types.js";
import { connectCommand, getConnectCoreOptions } from "../product.js";

export function getConnectionDir(): string {
  return (
    process.env.NEOZIP_CONNECTION_DIR?.trim() ||
    path.join(os.homedir(), ".neozip", "connection")
  );
}

const MANIFEST_PATH = () => path.join(getConnectionDir(), "manifest.json");
const CONNECTIONS_DIR = () => path.join(getConnectionDir(), "connections");

function ensureDir() {
  fs.mkdirSync(getConnectionDir(), { recursive: true, mode: 0o700 });
  fs.mkdirSync(CONNECTIONS_DIR(), { recursive: true, mode: 0o700 });
}

function connectionDir(id: string) {
  return path.join(CONNECTIONS_DIR(), id);
}

function publicPath(id: string) {
  return path.join(connectionDir(id), "public.json");
}

function secretsPath(id: string) {
  return path.join(connectionDir(id), "secrets.enc");
}

function readManifest(): ConnectionManifest {
  if (!fs.existsSync(MANIFEST_PATH())) {
    return { version: 1, activeConnectionId: null, workspaces: {} };
  }
  return JSON.parse(fs.readFileSync(MANIFEST_PATH(), "utf8")) as ConnectionManifest;
}

function writeManifest(manifest: ConnectionManifest) {
  ensureDir();
  fs.writeFileSync(MANIFEST_PATH(), JSON.stringify(manifest, null, 2) + "\n", {
    mode: 0o600,
  });
}

function workspaceKey(origin: string): string {
  return normalizeTokenServiceOrigin(origin) || "__unbound__";
}

function getWorkspace(manifest: ConnectionManifest, origin: string): ConnectionWorkspace {
  const key = workspaceKey(origin);
  if (!manifest.workspaces[key]) {
    manifest.workspaces[key] = { connectionIds: [], activeConnectionId: null };
  }
  return manifest.workspaces[key]!;
}

type ConnectionPublicRecord = ConnectionPublicMeta & Record<string, unknown>;

function readConnectionPublicRecord(id: string): ConnectionPublicRecord | null {
  const p = publicPath(id);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8")) as ConnectionPublicRecord;
}

/** Merge a patch into existing public.json without dropping desktop or future unknown keys. */
function mergeConnectionPublic(
  existing: ConnectionPublicRecord,
  patch: Partial<ConnectionPublicMeta>
): ConnectionPublicRecord {
  const { id: _ignored, ...restPatch } = patch;
  return {
    ...existing,
    ...restPatch,
    id: existing.id,
    updatedAt: new Date().toISOString(),
  };
}

export function readConnectionPublic(id: string): ConnectionPublicMeta | null {
  return readConnectionPublicRecord(id);
}

export function readConnectionSecrets(id: string): ConnectionSecrets | null {
  const sp = secretsPath(id);
  if (!fs.existsSync(sp)) return null;
  try {
    return decryptSecrets<ConnectionSecrets>(fs.readFileSync(sp, "utf8"));
  } catch {
    return null;
  }
}

export function listConnectionIds(): string[] {
  if (!fs.existsSync(CONNECTIONS_DIR())) return [];
  return fs
    .readdirSync(CONNECTIONS_DIR(), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

export function listConnections(): ConnectionPublicMeta[] {
  return listConnectionIds()
    .map((id) => readConnectionPublic(id))
    .filter((c): c is ConnectionPublicMeta => c !== null);
}

export function getActiveConnectionId(): string | null {
  const manifest = readManifest();
  if (manifest.activeConnectionId) return manifest.activeConnectionId;
  return null;
}

export function getActiveConnection(): ConnectionPublicMeta | null {
  const id = getActiveConnectionId();
  if (!id) return null;
  return readConnectionPublic(id);
}

export function readActiveConnectionSecrets(): ConnectionSecrets | null {
  const id = getActiveConnectionId();
  if (!id) return null;
  return readConnectionSecrets(id);
}

function writeConnectionPublic(meta: ConnectionPublicMeta | ConnectionPublicRecord) {
  ensureDir();
  const dir = connectionDir(meta.id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(publicPath(meta.id), JSON.stringify(meta, null, 2) + "\n", {
    mode: 0o600,
  });
}

function writeConnectionSecrets(id: string, secrets: ConnectionSecrets) {
  ensureDir();
  fs.writeFileSync(secretsPath(id), encryptSecrets(secrets), { mode: 0o600 });
}

function registerInWorkspace(manifest: ConnectionManifest, origin: string, id: string) {
  const ws = getWorkspace(manifest, origin);
  if (!ws.connectionIds.includes(id)) {
    ws.connectionIds.push(id);
  }
  ws.activeConnectionId = id;
  manifest.activeConnectionId = id;
}

export function createConnection(input: {
  label?: string;
  tokenServiceUrl?: string;
}): ConnectionPublicMeta {
  const now = new Date().toISOString();
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  const meta: ConnectionPublicMeta = {
    id: crypto.randomUUID(),
    label: input.label?.trim() || "default",
    tokenServiceOrigin: origin,
    defaultNetwork: defaultNetworkNameForTokenServiceOrigin(origin),
    email: null,
    emailVerified: false,
    emailVerifiedAt: null,
    evmAddress: null,
    walletId: null,
    linkId: null,
    identityKeyId: null,
    x25519PublicKeySpkiB64: null,
    x25519Fingerprint: null,
    onboardingCompleteAt: null,
    createdAt: now,
    updatedAt: now,
  };
  writeConnectionPublic(meta);
  writeConnectionSecrets(meta.id, {
    accessToken: null,
    accessTokenObtainedAt: null,
    accessTokenExpiresAt: null,
    evmPrivateKeyHex: null,
  });
  const manifest = readManifest();
  registerInWorkspace(manifest, origin, meta.id);
  writeManifest(manifest);
  return meta;
}

export function selectConnection(connectionId: string): ConnectionPublicMeta {
  const meta = readConnectionPublic(connectionId);
  if (!meta) throw new Error(`Connection not found: ${connectionId}`);
  const manifest = readManifest();
  registerInWorkspace(manifest, meta.tokenServiceOrigin, connectionId);
  writeManifest(manifest);
  return meta;
}

export function ensureActiveConnection(input?: {
  label?: string;
  tokenServiceUrl?: string;
}): ConnectionPublicMeta {
  const active = getActiveConnection();
  if (active) return active;
  const origin = resolveTokenServiceOrigin(input?.tokenServiceUrl);
  const manifest = readManifest();
  const ws = manifest.workspaces[workspaceKey(origin)];
  if (ws?.activeConnectionId) {
    const existing = readConnectionPublic(ws.activeConnectionId);
    if (existing) {
      manifest.activeConnectionId = existing.id;
      writeManifest(manifest);
      return existing;
    }
  }
  return createConnection({
    label: input?.label,
    tokenServiceUrl: input?.tokenServiceUrl,
  });
}

export function updateConnection(
  connectionId: string,
  patch: Partial<ConnectionPublicMeta>
): ConnectionPublicMeta {
  const existing = readConnectionPublicRecord(connectionId);
  if (!existing) throw new Error(`Connection not found: ${connectionId}`);
  const updated = mergeConnectionPublic(existing, patch);
  writeConnectionPublic(updated);
  return updated;
}

export function saveAccessToken(
  connectionId: string,
  accessToken: string,
  email: string,
  expiresAt?: number | null
): ConnectionPublicMeta {
  const secrets = readConnectionSecrets(connectionId) ?? emptySecrets();
  secrets.accessToken = accessToken;
  secrets.accessTokenObtainedAt = Date.now();
  secrets.accessTokenExpiresAt = expiresAt ?? null;
  writeConnectionSecrets(connectionId, secrets);
  const now = new Date().toISOString();
  return updateConnection(connectionId, {
    email: email.trim().toLowerCase(),
    emailVerified: true,
    emailVerifiedAt: now,
  });
}

export function saveEvmWallet(
  connectionId: string,
  evmPrivateKeyHex: string,
  evmAddress: string
): ConnectionPublicMeta {
  const secrets = readConnectionSecrets(connectionId) ?? emptySecrets();
  secrets.evmPrivateKeyHex = evmPrivateKeyHex.replace(/^0x/i, "");
  writeConnectionSecrets(connectionId, secrets);
  return updateConnection(connectionId, { evmAddress });
}

export function saveWalletLink(
  connectionId: string,
  walletId: number,
  linkId: number,
  evmAddress: string
): ConnectionPublicMeta {
  return updateConnection(connectionId, { walletId, linkId, evmAddress });
}

export function saveIdentityProvision(
  connectionId: string,
  identityKeyId: number,
  x25519PublicKeySpkiB64: string
): ConnectionPublicMeta {
  const now = new Date().toISOString();
  return updateConnection(connectionId, {
    identityKeyId,
    x25519PublicKeySpkiB64,
    x25519Fingerprint: maskPublicKey(x25519PublicKeySpkiB64),
    onboardingCompleteAt: now,
  });
}

export function savePhoneVerified(
  connectionId: string,
  phoneE164: string
): ConnectionPublicMeta {
  const now = new Date().toISOString();
  return updateConnection(connectionId, {
    phoneE164: phoneE164.trim(),
    phoneVerifiedAt: now,
  });
}

function emptySecrets(): ConnectionSecrets {
  return {
    accessToken: null,
    accessTokenObtainedAt: null,
    accessTokenExpiresAt: null,
    evmPrivateKeyHex: null,
  };
}

export function logoutConnection(connectionId?: string): {
  connectionId: string;
  label: string;
  wasActive: boolean;
} {
  const id = connectionId?.trim() || getActiveConnectionId();
  if (!id) {
    throw new Error(`No connection to log out. Run ${connectCommand()} first.`);
  }
  const meta = readConnectionPublic(id);
  if (!meta) throw new Error(`Connection not found: ${id}`);

  writeConnectionSecrets(id, emptySecrets());
  updateConnection(id, {
    email: null,
    emailVerified: false,
    emailVerifiedAt: null,
    evmAddress: null,
    walletId: null,
    linkId: null,
    identityKeyId: null,
    x25519PublicKeySpkiB64: null,
    x25519Fingerprint: null,
    onboardingCompleteAt: null,
    phoneE164: null,
    phoneVerifiedAt: null,
  });

  const manifest = readManifest();
  const wasActive = manifest.activeConnectionId === id;
  if (wasActive) {
    manifest.activeConnectionId = null;
    const ws = manifest.workspaces[workspaceKey(meta.tokenServiceOrigin)];
    if (ws) ws.activeConnectionId = null;
    writeManifest(manifest);
  }
  return { connectionId: id, label: meta.label, wasActive };
}

function pickNextActiveConnectionId(manifest: ConnectionManifest): string | null {
  for (const ws of Object.values(manifest.workspaces)) {
    if (ws.activeConnectionId && readConnectionPublic(ws.activeConnectionId)) {
      return ws.activeConnectionId;
    }
    for (const id of ws.connectionIds) {
      if (readConnectionPublic(id)) return id;
    }
  }
  return null;
}

/** Remove a connection and its secrets from disk. */
export function deleteConnection(connectionId: string): {
  connectionId: string;
  label: string;
  newActiveConnectionId: string | null;
} {
  const id = connectionId.trim();
  const meta = readConnectionPublic(id);
  if (!meta) throw new Error(`Connection not found: ${id}`);

  const dir = connectionDir(id);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const manifest = readManifest();
  const wsKey = workspaceKey(meta.tokenServiceOrigin);
  const ws = manifest.workspaces[wsKey];
  if (ws) {
    ws.connectionIds = ws.connectionIds.filter((existingId) => existingId !== id);
    if (ws.activeConnectionId === id) {
      ws.activeConnectionId = ws.connectionIds[0] ?? null;
    }
    if (ws.connectionIds.length === 0) {
      delete manifest.workspaces[wsKey];
    }
  }

  if (manifest.activeConnectionId === id) {
    manifest.activeConnectionId = pickNextActiveConnectionId(manifest);
  }

  writeManifest(manifest);
  return {
    connectionId: id,
    label: meta.label,
    newActiveConnectionId: manifest.activeConnectionId,
  };
}

export function clearConnectionCredentialsFromEnv(): void {
  delete process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN;
  delete process.env.NEOZIP_WALLET_PASSKEY;
  delete process.env.NEOZIP_RECIPIENT_EMAIL;
}

/** Merge active connection into env when env does not override. */
export function applyActiveConnectionToEnv(): {
  applied: boolean;
  connectionId: string | null;
} {
  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();
  if (!meta || !secrets) {
    return { applied: false, connectionId: null };
  }

  if (
    getConnectCoreOptions().allowTokenServiceUrlEnv &&
    !process.env.TOKEN_SERVICE_URL &&
    meta.tokenServiceOrigin
  ) {
    process.env.TOKEN_SERVICE_URL = meta.tokenServiceOrigin;
  }
  if (!process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN && secrets.accessToken) {
    process.env.NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN = secrets.accessToken;
  }
  if (!process.env.NEOZIP_WALLET_PASSKEY && secrets.evmPrivateKeyHex) {
    process.env.NEOZIP_WALLET_PASSKEY = secrets.evmPrivateKeyHex;
  }
  if (!process.env.NEOZIP_RECIPIENT_EMAIL && meta.email) {
    process.env.NEOZIP_RECIPIENT_EMAIL = meta.email;
  }

  return { applied: true, connectionId: meta.id };
}

export function connectionPathFor(id: string): string {
  return connectionDir(id);
}
