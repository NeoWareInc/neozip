import { z } from "zod";
import { getTokenServiceUrl } from "neozip-blockchain/token-service";
import { hasConfiguredIdentityKey } from "../connection/core.js";
import { getConnectionStorePath } from "../connection/core.js";
import { computeConnectionPhase } from "../connection/core.js";
import type { AuthGuard } from "../security/auth.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { maskEmail } from "../connection/core.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const walletConfigStatusParameters = z.object({
  options: z
    .object({
      format: z.enum(["text", "json"]).optional(),
    })
    .optional(),
});

export interface WalletConfigStatusReport {
  capabilities: string[];
  capabilitiesMode: NeoZipMcpConfig["capabilitiesMode"];
  walletKey: { configured: boolean; source: string | null };
  network: { value: string; source: string };
  recipientEmail: { configured: boolean; masked: string | null; source: string | null };
  tokenServiceUrl: string;
  flags: {
    identityPrivateKeyHex: boolean;
    tokenServiceAccessToken: boolean;
    apiKey: boolean;
  };
  connection: {
    storePath: string;
    activeId: string | null;
    phase: string;
  };
  readiness: {
    mintReady: boolean;
    tokenizeReady: boolean;
    timestampReady: boolean;
    recipientDecryptConfigured: boolean;
    recipientDecryptUnwrapPath: "env-hex" | "wallet+token" | null;
  };
  relatedTools: string[];
}

export function buildWalletConfigStatusReport(
  config: NeoZipMcpConfig,
  auth: AuthGuard
): WalletConfigStatusReport {
  const tokenServiceUrl = getTokenServiceUrl({
    serverUrl: config.tokenServiceUrl || undefined,
  });

  let recipientDecryptUnwrapPath: WalletConfigStatusReport["readiness"]["recipientDecryptUnwrapPath"] =
    null;
  if (config.identityPrivateKeyHex?.trim()) {
    recipientDecryptUnwrapPath = "env-hex";
  } else if (
    config.tokenServiceAccessToken?.trim() &&
    config.walletKey?.trim()
  ) {
    recipientDecryptUnwrapPath = "wallet+token";
  }

  return {
    capabilities: config.capabilities,
    capabilitiesMode: config.capabilitiesMode,
    walletKey: {
      configured: auth.hasWalletKey(),
      source: config.walletKeySource,
    },
    network: {
      value: config.network,
      source: config.networkSource,
    },
    recipientEmail: {
      configured: Boolean(config.recipientEmail?.trim()),
      masked: config.recipientEmail
        ? maskEmail(config.recipientEmail)
        : null,
      source: config.recipientEmailSource,
    },
    tokenServiceUrl,
    flags: {
      identityPrivateKeyHex: Boolean(config.identityPrivateKeyHex?.trim()),
      tokenServiceAccessToken: Boolean(config.tokenServiceAccessToken?.trim()),
      apiKey: Boolean(config.apiKey?.trim()),
    },
    connection: {
      storePath: getConnectionStorePath(),
      activeId: config.mcpProfileActiveId,
      phase: computeConnectionPhase(),
    },
    readiness: {
      mintReady: auth.hasWalletKey(),
      tokenizeReady: auth.hasWalletKey(),
      timestampReady: Boolean(config.recipientEmail?.trim()),
      recipientDecryptConfigured: hasConfiguredIdentityKey(config),
      recipientDecryptUnwrapPath,
    },
    relatedTools: ["wallet_info", "identity_status", "token_service_status"],
  };
}

export function formatWalletConfigStatusText(report: WalletConfigStatusReport): string {
  const lines: string[] = [];
  lines.push("Wallet & MCP configuration status");
  lines.push("=================================");
  const modeHint =
    report.capabilitiesMode === "auto" ? " (auto)" : "";
  lines.push(`Capabilities: ${report.capabilities.join(", ")}${modeHint}`);
  lines.push("");
  lines.push("Sources: neozip-connect profile (~/.neozip/connection/)");
  lines.push(
    `  EVM wallet key: ${report.walletKey.configured ? "configured" : "not configured"} (source: ${report.walletKey.source ?? "none"})`
  );
  lines.push(
    `  Network: ${report.network.value} (source: ${report.network.source})`
  );
  if (report.recipientEmail.configured) {
    lines.push(
      `  Recipient email: ${report.recipientEmail.masked} (source: ${report.recipientEmail.source})`
    );
  } else {
    lines.push("  Recipient email: not configured");
  }
  lines.push(`  Token Service URL: ${report.tokenServiceUrl}`);
  lines.push("");
  lines.push("Connection:");
  lines.push(`  Store: ${report.connection.storePath}`);
  lines.push(`  Active connection: ${report.connection.activeId ?? "none"}`);
  lines.push(`  Phase: ${report.connection.phase}`);
  lines.push("");
  lines.push("Secret flags (values never shown):");
  lines.push(
    `  NEOZIP_IDENTITY_PRIVATE_KEY_HEX: ${report.flags.identityPrivateKeyHex ? "set" : "not set"}`
  );
  lines.push(
    `  Token Service access token (connect): ${report.flags.tokenServiceAccessToken ? "configured" : "not configured"}`
  );
  lines.push(
    `  NEOZIP_MCP_API_KEY: ${report.flags.apiKey ? "set" : "not set"}`
  );
  lines.push("");
  lines.push("Readiness:");
  lines.push(`  mint: ${report.readiness.mintReady ? "ready" : "needs neozip-connect wallet"}`);
  lines.push(
    `  tokenize (compress): ${report.readiness.tokenizeReady ? "ready" : "needs neozip-connect wallet"}`
  );
  lines.push(
    `  timestamp/stamp: ${report.readiness.timestampReady ? "ready" : "needs neozip-connect verified email"}`
  );
  lines.push(
    `  recipient decrypt configured: ${report.readiness.recipientDecryptConfigured ? "yes" : "no"}`
  );
  if (report.readiness.recipientDecryptUnwrapPath) {
    lines.push(
      `  recipient decrypt path: ${report.readiness.recipientDecryptUnwrapPath}`
    );
  }
  lines.push("");
  lines.push(
    `Related: ${report.relatedTools.join(", ")} (balance/address via wallet_info; Token Service crypto via identity_status)`
  );
  return lines.join("\n");
}

export async function executeWalletConfigStatus(
  args: z.infer<typeof walletConfigStatusParameters>,
  config: NeoZipMcpConfig,
  auth: AuthGuard
): Promise<ToolResult> {
  try {
    const report = buildWalletConfigStatusReport(config, auth);
    const format = args.options?.format ?? "text";
    if (format === "json") {
      return successResult(JSON.stringify({ success: true, ...report }, null, 2));
    }
    return successResult(formatWalletConfigStatusText(report));
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
