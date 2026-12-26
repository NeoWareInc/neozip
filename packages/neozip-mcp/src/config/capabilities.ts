import { computeConnectionPhase } from "../connection/core.js";
import { readActiveConnectionSecrets } from "../connection/core.js";
import { isAccessTokenExpired } from "../connection/core.js";
import type { ToolGroup } from "../types/index.js";

const AUTO_READY: ToolGroup[] = ["zip", "blockchain", "readonly"];
const AUTO_PENDING: ToolGroup[] = ["zip", "readonly"];

export type CapabilitiesMode = "auto" | "explicit";

export function isAutoCapabilitiesMode(raw: string | undefined): boolean {
  const trimmed = raw?.trim().toLowerCase();
  return trimmed === undefined || trimmed === "" || trimmed === "auto";
}

export function isConnectReadyForAutoCapabilities(): boolean {
  if (computeConnectionPhase() !== "ready") {
    return false;
  }
  const secrets = readActiveConnectionSecrets();
  return !isAccessTokenExpired(secrets);
}

function parseExplicitCapabilities(raw: string): ToolGroup[] {
  const groups = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is ToolGroup =>
      ["zip", "blockchain", "readonly", "account", "wiki", "prune"].includes(s)
    );
  return groups.length > 0 ? groups : ["zip"];
}

export function resolveCapabilities(raw: string | undefined): {
  capabilities: ToolGroup[];
  mode: CapabilitiesMode;
} {
  if (isAutoCapabilitiesMode(raw)) {
    const ready = isConnectReadyForAutoCapabilities();
    return {
      capabilities: ready ? [...AUTO_READY] : [...AUTO_PENDING],
      mode: "auto",
    };
  }
  return {
    capabilities: parseExplicitCapabilities(raw!),
    mode: "explicit",
  };
}
