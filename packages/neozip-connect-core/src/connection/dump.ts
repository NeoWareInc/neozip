import * as fs from "node:fs";
import { computeConnectionPhase, computeConnectionPhaseForId } from "./phase.js";
import {
  connectionPathFor,
  getActiveConnectionId,
  getConnectionDir,
  listConnectionIds,
  listConnections,
  readConnectionPublic,
} from "./store.js";
import type {
  ConnectionManifest,
  ConnectionPhase,
  ConnectionPublicMeta,
} from "./types.js";
import { formatNetworkLabel, networkForConnectionOrigin } from "./cli-prefs.js";

export interface ConnectionDumpEntry {
  id: string;
  path: string;
  active: boolean;
  hasSecretsEnc: boolean;
  public: ConnectionPublicMeta;
}

export interface ConnectionDump {
  connectionDir: string;
  phase: ConnectionPhase;
  manifest: ConnectionManifest;
  connections: ConnectionDumpEntry[];
}

function readManifestForDump(): ConnectionManifest {
  const manifestPath = `${getConnectionDir()}/manifest.json`;
  if (!fs.existsSync(manifestPath)) {
    return { version: 1, activeConnectionId: null, workspaces: {} };
  }
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ConnectionManifest;
}

/** Safe snapshot of manifest + public.json files (never includes secrets.enc). */
export function buildConnectionDump(options?: {
  connectionId?: string;
}): ConnectionDump {
  const manifest = readManifestForDump();
  const activeId = getActiveConnectionId();
  const requestedId = options?.connectionId?.trim();

  let ids = listConnectionIds();
  if (requestedId) {
    if (!readConnectionPublic(requestedId)) {
      throw new Error(`Connection not found: ${requestedId}`);
    }
    ids = [requestedId];
  }

  const connections: ConnectionDumpEntry[] = [];
  for (const id of ids) {
    const meta = readConnectionPublic(id);
    if (!meta) continue;
    connections.push({
      id,
      path: connectionPathFor(id),
      active: id === activeId,
      hasSecretsEnc: fs.existsSync(`${connectionPathFor(id)}/secrets.enc`),
      public: meta,
    });
  }

  return {
    connectionDir: getConnectionDir(),
    phase: computeConnectionPhase(),
    manifest,
    connections,
  };
}

export function formatConnectionDump(snapshot: ConnectionDump): string {
  return JSON.stringify(snapshot, null, 2);
}

function formatAccountLine(meta: ConnectionPublicMeta, activeId: string | null): string[] {
  const phase = computeConnectionPhaseForId(meta.id);
  const active = meta.id === activeId ? " [active]" : "";
  const email = meta.email ?? "no email";
  const wallet = meta.evmAddress ?? "no wallet";
  const phone = meta.phoneVerifiedAt
    ? "phone verified"
    : meta.phoneE164
      ? "phone pending"
      : "no phone";
  const ready = meta.onboardingCompleteAt ? "onboarding complete" : "onboarding incomplete";

  return [
    `  • ${meta.label}${active}`,
    `    Email: ${email}`,
    `    Token Service: ${meta.tokenServiceOrigin}`,
    `    Network: ${formatNetworkLabel(
      networkForConnectionOrigin(meta.tokenServiceOrigin, meta.defaultNetwork)
    )}`,
    `    Phase: ${phase} · Wallet: ${wallet}`,
    `    ${phone} · ${ready}`,
  ];
}

/** Human-readable summary of all saved accounts (no secrets). */
export function formatConnectionsSummaryText(): string {
  const activeId = getActiveConnectionId();
  const connections = listConnections();
  if (connections.length === 0) {
    return `Connection store: ${getConnectionDir()}\nNo saved accounts.`;
  }

  const lines = [
    `Connection store: ${getConnectionDir()}`,
    `Saved accounts (${connections.length}):`,
    ...connections.flatMap((conn) => formatAccountLine(conn, activeId)),
  ];
  return lines.join("\n");
}
