import type { AccountPhase } from "../account/types.js";
import { needsPhoneVerification } from "./phone.js";
import {
  getActiveConnection,
  getActiveConnectionId,
  listConnectionIds,
  listConnections,
  readActiveConnectionSecrets,
  readConnectionPublic,
  readConnectionSecrets,
} from "./store.js";
import type { ConnectionPhase } from "./types.js";
import { connectCommand } from "../product.js";

export interface NextConnectCommandContext {
  email?: string | null;
  phoneE164?: string | null;
}

function shellQuote(value: string): string {
  if (/^[a-zA-Z0-9@._+-]+$/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

function phaseFromConnection(
  meta: ReturnType<typeof readConnectionPublic>,
  secrets: ReturnType<typeof readConnectionSecrets>
): ConnectionPhase {
  if (!meta || !secrets) return "no_profile";

  if (!secrets.accessToken || !meta.emailVerified) {
    return "email_unverified";
  }
  if (meta.phoneE164 && !meta.phoneVerifiedAt) {
    return "phone_required";
  }
  if (!secrets.evmPrivateKeyHex || !meta.evmAddress) {
    return "no_wallet";
  }
  if (!meta.walletId || meta.linkId == null) {
    return "wallet_unlinked";
  }
  if (!meta.identityKeyId) {
    return "identity_missing";
  }
  return "ready";
}

export function computeConnectionPhaseForId(connectionId: string): ConnectionPhase {
  return phaseFromConnection(
    readConnectionPublic(connectionId),
    readConnectionSecrets(connectionId)
  );
}

export function listReadyConnectionIds(): string[] {
  return listConnectionIds().filter((id) => computeConnectionPhaseForId(id) === "ready");
}

export function computeConnectionPhase(): ConnectionPhase {
  const connectionId = getActiveConnectionId();
  if (!connectionId) {
    return listConnections().length > 0 ? "no_profile" : "no_profile";
  }

  return phaseFromConnection(getActiveConnection(), readActiveConnectionSecrets());
}

/** Async phase that accounts for coordinator phone requirement. */
export async function resolveConnectionPhase(
  tokenServiceUrl?: string
): Promise<ConnectionPhase> {
  const phase = computeConnectionPhase();
  if (phase === "phone_required") return phase;

  const meta = getActiveConnection();
  if (!meta) return phase;

  const origin = tokenServiceUrl?.trim() || meta.tokenServiceOrigin;
  if (await needsPhoneVerification(meta, origin)) {
    return "phone_required";
  }
  return phase;
}

export function accountPhaseFromConnection(): AccountPhase {
  const phase = computeConnectionPhase();
  if (phase === "awaiting_code" || phase === "phone_required") {
    return "email_unverified";
  }
  return phase;
}

/** Scriptable next step for incomplete phases (used by CLI JSON and MCP errors). */
export function nextConnectCommand(
  phase: ConnectionPhase,
  context?: NextConnectCommandContext
): string | undefined {
  const email = context?.email?.trim().toLowerCase();
  const phone = context?.phoneE164?.trim();

  switch (phase) {
    case "ready":
      return undefined;
    case "no_profile":
      return email
        ? `${connectCommand()} register --email ${shellQuote(email)}`
        : `${connectCommand()} register --email user@example.com`;
    case "awaiting_code":
    case "email_unverified":
      return email
        ? `${connectCommand()} verify --email ${shellQuote(email)} --code 123456`
        : `${connectCommand()} register --email user@example.com`;
    case "phone_required":
      return phone
        ? `${connectCommand()} phone verify --phone ${shellQuote(phone)} --code 123456`
        : `${connectCommand()} phone request --phone +14155551234`;
    case "no_wallet":
      return `${connectCommand()} wallet create --ack-backup`;
    case "wallet_unlinked":
    case "identity_missing":
      return `${connectCommand()} finish`;
    case "degraded":
      return `${connectCommand()} status`;
    default:
      return `${connectCommand()}`;
  }
}
