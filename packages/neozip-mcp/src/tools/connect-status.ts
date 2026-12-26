import { z } from "zod";
import { getConnectionStorePath } from "../connection/core.js";
import {
  diagnoseUnrecoverableStore,
  formatUnrecoverableStoreMessage,
  interactiveConnectCommand,
  listReadableConnectionIds,
} from "../connection/core.js";
import {
  computeConnectionPhase,
  nextConnectCommand,
} from "../connection/core.js";
import {
  COMPRESS_OPTION_REQUIREMENTS,
  connectInfoUrl,
  getCompressOptionReadiness,
  isTokenServiceConfigured,
  nextConnectCommandForCurrentConnection,
} from "../connection/setup-guidance.js";
import {
  getActiveConnection,
  getActiveConnectionId,
  listConnectionIds,
  readActiveConnectionSecrets,
} from "../connection/core.js";
import {
  formatTokenReauthGuidance,
  isAccessTokenExpired,
} from "../connection/core.js";
import type { AuthGuard } from "../security/auth.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { maskEmail } from "../connection/core.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const connectStatusParameters = z.object({
  options: z
    .object({
      format: z.enum(["text", "json"]).optional(),
    })
    .optional(),
});

export function buildConnectStatusReport(config: NeoZipMcpConfig, auth: AuthGuard) {
  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();
  const phase = computeConnectionPhase();
  const compressOptions = getCompressOptionReadiness(config, auth);
  const unrecoverable = diagnoseUnrecoverableStore();
  const accessTokenExpired = isAccessTokenExpired(secrets);
  const scriptableNextCommand =
    nextConnectCommand(phase, {
      email: meta?.email,
      phoneE164: meta?.phoneE164,
    }) ?? (phase === "ready" ? "neozip-connect status" : interactiveConnectCommand());

  const tokenServiceReady =
    isTokenServiceConfigured(config) && !accessTokenExpired;
  const walletReady = auth.hasWalletKey() && phase === "ready" && !accessTokenExpired;

  return {
    phase,
    connectionStore: getConnectionStorePath(),
    connectionCount: listConnectionIds().length,
    readableConnectionCount: listReadableConnectionIds().length,
    activeConnectionId: getActiveConnectionId(),
    label: meta?.label ?? null,
    email: meta?.email ? maskEmail(meta.email) : null,
    tokenServiceUrl: config.tokenServiceUrl,
    accessTokenExpired,
    storeHealth: unrecoverable
      ? {
          status: "unrecoverable" as const,
          kind: unrecoverable.kind,
          message: formatUnrecoverableStoreMessage(unrecoverable),
          resetRecommended: true,
        }
      : { status: "ok" as const },
    nextCommand: nextConnectCommandForCurrentConnection(),
    scriptableNextCommand,
    connectCli: interactiveConnectCommand(),
    infoUrl: connectInfoUrl(config),
    compressOptionRequirements: COMPRESS_OPTION_REQUIREMENTS,
    compressOptions,
    toolReadiness: {
      stamp: {
        ready: tokenServiceReady && Boolean(config.recipientEmail?.trim()),
        requires: "Verified email via neozip-connect",
      },
      mint: {
        ready: walletReady,
        requires: "Full neozip-connect profile with wallet",
      },
      tokenize: {
        ready: compressOptions.tokenize.ready,
        requires: compressOptions.tokenize.requires,
      },
    },
    reloadHint:
      "Run neozip-connect (interactive wizard) in a terminal, then reload MCP in Cursor Settings.",
    relatedTools: ["wallet_config_status", "identity_status", "token_service_status"],
  };
}

function formatConnectStatusText(
  report: ReturnType<typeof buildConnectStatusReport>
): string {
  const lines: string[] = [];
  lines.push("neozip-connect status");
  lines.push("==================");
  lines.push(`Phase: ${report.phase}`);
  lines.push(`Store: ${report.connectionStore}`);
  lines.push(
    `Connections: ${report.connectionCount} saved, ${report.readableConnectionCount} readable`
  );
  if (report.activeConnectionId) {
    lines.push(`Active connection: ${report.activeConnectionId}`);
    if (report.label) lines.push(`Label: ${report.label}`);
    if (report.email) lines.push(`Email: ${report.email}`);
  } else {
    lines.push("Active connection: none");
  }
  if (report.tokenServiceUrl) {
    lines.push(`Token Service: ${report.tokenServiceUrl}`);
  }
  if (report.accessTokenExpired) {
    lines.push("");
    lines.push("Token Service access token: expired — re-authenticate required");
  }
  if (report.storeHealth.status === "unrecoverable") {
    lines.push("");
    lines.push("Store health: unrecoverable");
    lines.push(`  ${report.storeHealth.message}`);
    lines.push(`  Run ${report.connectCli} — the wizard offers reset at startup.`);
  }
  lines.push("");
  lines.push("compress options (requires neozip-connect):");
  for (const [key, req] of Object.entries(report.compressOptionRequirements)) {
    const ready = report.compressOptions[key as keyof typeof report.compressOptions];
    lines.push(
      `  options.${key}: ${ready.ready ? "ready" : "not ready"} — ${req.summary}`
    );
  }
  lines.push("");
  lines.push("other blockchain tools:");
  for (const [key, item] of Object.entries(report.toolReadiness)) {
    lines.push(
      `  ${key}: ${item.ready ? "ready" : "not ready"} — ${item.requires}`
    );
  }
  lines.push("");
  lines.push("Run in a terminal:");
  lines.push(`  Interactive wizard: ${report.nextCommand}`);
  if (report.scriptableNextCommand !== report.nextCommand) {
    lines.push(`  Scriptable step:    ${report.scriptableNextCommand}`);
  }
  if (report.accessTokenExpired) {
    lines.push("");
    const activeEmail = getActiveConnection()?.email;
    lines.push(formatTokenReauthGuidance(activeEmail));
  }
  lines.push("");
  lines.push(
    `${report.connectCli} is installed with neozip-mcp. ${report.reloadHint}`
  );
  lines.push(`More information: ${report.infoUrl}`);
  lines.push(`Related tools: ${report.relatedTools.join(", ")}`);
  return lines.join("\n");
}

export async function executeConnectStatus(
  args: z.infer<typeof connectStatusParameters>,
  config: NeoZipMcpConfig,
  auth: AuthGuard
): Promise<ToolResult> {
  try {
    const report = buildConnectStatusReport(config, auth);
    const format = args.options?.format ?? "text";
    if (format === "json") {
      return successResult(JSON.stringify({ success: true, ...report }, null, 2));
    }
    return successResult(formatConnectStatusText(report));
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
