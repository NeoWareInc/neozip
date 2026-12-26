import { getTokenServiceUrl } from "neozip-blockchain/token-service";
import type { AuthGuard } from "../security/auth.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import {
  interactiveConnectCommand,
  recommendedConnectCommand,
} from "./core.js";
import { computeConnectionPhase } from "./core.js";
import {
  getActiveConnection,
  readActiveConnectionSecrets,
} from "./core.js";
import type { ConnectionPhase } from "./core.js";
import { isAccessTokenExpired, formatTokenReauthGuidance } from "./core.js";

/** Info page URL; override until the Token Service hosts /info. */
export function tokenServiceInfoUrl(config: NeoZipMcpConfig): string {
  const fromEnv = process.env.NEOZIP_TOKEN_SERVICE_INFO_URL?.trim();
  if (fromEnv) return fromEnv;
  const base = getTokenServiceUrl({
    serverUrl: config.tokenServiceUrl || undefined,
  });
  return `${base.replace(/\/+$/, "")}/info`;
}

/** True when neozip-connect has verified email + access token (and token is not expired). */
export function isTokenServiceConfigured(_config: NeoZipMcpConfig): boolean {
  if (computeConnectionPhase() === "ready") return true;

  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();
  if (meta?.emailVerified && secrets?.accessToken?.trim()) {
    if (isAccessTokenExpired(secrets)) return false;
    return true;
  }

  return false;
}

export type CompressBlockchainOption = "timestamp" | "tokenize" | "recipientEmails";

export const COMPRESS_OPTION_REQUIREMENTS: Record<
  CompressBlockchainOption,
  { summary: string; connectStep: string }
> = {
  timestamp: {
    summary: "NeoZip Token Service verified email",
    connectStep: `${interactiveConnectCommand()} (interactive wizard)`,
  },
  tokenize: {
    summary: "EVM wallet from neozip-connect",
    connectStep: `${interactiveConnectCommand()} (interactive wizard)`,
  },
  recipientEmails: {
    summary: "Full neozip-connect profile (email, wallet, identity)",
    connectStep: `${interactiveConnectCommand()} (interactive wizard)`,
  },
};

const CONNECT_INSTALL_HINT =
  `${interactiveConnectCommand()} is installed alongside neozip-mcp (same npm/pnpm package). ` +
  "Run it with no arguments for the interactive setup wizard.";

/** Recommended command: interactive wizard unless already ready. */
export function nextConnectCommandForCurrentConnection(): string {
  return recommendedConnectCommand();
}

export function connectInfoUrl(config: NeoZipMcpConfig): string {
  return tokenServiceInfoUrl(config);
}

export interface CompressOptionReadiness {
  ready: boolean;
  requires: string;
  nextCommand: string;
}

export function getCompressOptionReadiness(
  config: NeoZipMcpConfig,
  auth: AuthGuard
): Record<CompressBlockchainOption, CompressOptionReadiness> {
  const next = nextConnectCommandForCurrentConnection();
  const phase = computeConnectionPhase();

  return {
    timestamp: {
      ready:
        isTokenServiceConfigured(config) && Boolean(config.recipientEmail?.trim()),
      requires: COMPRESS_OPTION_REQUIREMENTS.timestamp.summary,
      nextCommand: phase === "ready" ? "neozip-connect status" : next,
    },
    tokenize: {
      ready:
        auth.hasWalletKey() &&
        phase === "ready" &&
        !isAccessTokenExpired(readActiveConnectionSecrets()),
      requires: COMPRESS_OPTION_REQUIREMENTS.tokenize.summary,
      nextCommand:
        auth.hasWalletKey() && phase === "ready" ? "neozip-connect status" : next,
    },
    recipientEmails: {
      ready: phase === "ready" && !isAccessTokenExpired(readActiveConnectionSecrets()),
      requires: COMPRESS_OPTION_REQUIREMENTS.recipientEmails.summary,
      nextCommand: phase === "ready" ? "neozip-connect status" : next,
    },
  };
}

export function formatConnectSetupError(
  ability: string,
  config: NeoZipMcpConfig,
  options?: { phase?: ConnectionPhase; nextCommand?: string }
): string {
  const phase = options?.phase ?? computeConnectionPhase();
  const nextCommand = options?.nextCommand ?? nextConnectCommandForCurrentConnection();
  const infoUrl = connectInfoUrl(config);

  return [
    `${ability} requires neozip-connect setup (current phase: ${phase}).`,
    "",
    "Run in a terminal (interactive wizard):",
    `  ${nextCommand}`,
    "",
    CONNECT_INSTALL_HINT,
    "When setup completes, reload MCP in Cursor Settings.",
    "",
    `More information: ${infoUrl}`,
    "",
    "Tip: call the connect_status MCP tool for compress option readiness.",
  ].join("\n");
}

/** One-shot preflight before compress blockchain options. */
export function checkCompressBlockchainPreflight(
  flags: {
    timestamp: boolean;
    tokenize: boolean;
    recipientEmails: boolean;
  },
  config: NeoZipMcpConfig,
  auth: AuthGuard,
  ability = "compress"
): string | null {
  const readiness = getCompressOptionReadiness(config, auth);
  const missing: string[] = [];

  if (flags.timestamp && !readiness.timestamp.ready) {
    missing.push(`options.timestamp — ${readiness.timestamp.requires}`);
  }
  if (flags.tokenize && !readiness.tokenize.ready) {
    missing.push(`options.tokenize — ${readiness.tokenize.requires}`);
  }
  if (flags.recipientEmails && !readiness.recipientEmails.ready) {
    missing.push(`options.recipientEmails — ${readiness.recipientEmails.requires}`);
  }

  if (missing.length === 0) {
    return null;
  }

  const phase = computeConnectionPhase();
  const nextCommand = nextConnectCommandForCurrentConnection();
  const infoUrl = connectInfoUrl(config);

  return [
    `${ability} cannot run with the requested blockchain options until neozip-connect is configured.`,
    "",
    "Missing:",
    ...missing.map((line) => `  - ${line}`),
    "",
    `Current phase: ${phase}`,
    "Run in a terminal (interactive wizard):",
    `  ${nextCommand}`,
    "",
    CONNECT_INSTALL_HINT,
    "When setup completes, reload MCP in Cursor Settings.",
    "",
    `More information: ${infoUrl}`,
    "",
    "Tip: call the connect_status MCP tool for compress option readiness.",
  ].join("\n");
}

export function requireWalletConfigured(
  ability: string,
  config: NeoZipMcpConfig,
  auth: AuthGuard
): string | null {
  if (auth.hasWalletKey()) return null;
  return formatConnectSetupError(ability, config);
}

/** Preflight for tools that need wallet + full connection (mint, on-chain tokenize). */
export function requireWalletForBlockchain(
  ability: string,
  config: NeoZipMcpConfig,
  auth: AuthGuard
): string | null {
  const walletErr = requireWalletConfigured(ability, config, auth);
  if (walletErr) return walletErr;

  const phase = computeConnectionPhase();
  if (phase !== "ready") {
    return formatConnectSetupError(ability, config, { phase });
  }

  const secrets = readActiveConnectionSecrets();
  if (isAccessTokenExpired(secrets)) {
    return [
      `${ability} requires a valid Token Service access token.`,
      "",
      formatTokenReauthGuidance(getActiveConnection()?.email),
    ].join("\n");
  }

  return null;
}
