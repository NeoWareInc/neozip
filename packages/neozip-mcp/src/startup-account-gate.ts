import { buildAccountStatusReport } from "./connection/core.js";
import { formatAccountStatusText } from "./connection/core.js";
import { hasLegacyMcpProfiles, migrateFromMcpProfileStore } from "./connection/core.js";
import { nextConnectCommand, resolveConnectionPhase } from "./connection/core.js";
import { promoteReadyActiveConnection } from "./connection/core.js";
import {
  getActiveConnection,
  readActiveConnectionSecrets,
  readConnectionPublic,
} from "./connection/core.js";
import {
  formatTokenReauthGuidance,
  isAccessTokenExpired,
} from "./connection/core.js";
import { ensureFreshTokenServiceToken } from "./connection/core.js";
import type { ConnectionPhase } from "./connection/core.js";
import type { NeoZipMcpConfig } from "./types/index.js";

function readConnectionPublicLabel(connectionId: string): string {
  return readConnectionPublic(connectionId)?.label ?? connectionId;
}

function accountRequirementFlag(): string | undefined {
  return (
    process.env.NEOZIP_MCP_REQUIRE_ACCOUNT?.trim() ||
    process.env.NEOZIP_REQUIRE_ACCOUNT?.trim()
  );
}

export function shouldRequireAccountAtStartup(config: NeoZipMcpConfig): boolean {
  const flag = accountRequirementFlag()?.toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") {
    return false;
  }
  if (flag === "true" || flag === "ready" || flag === "1") {
    return true;
  }
  if (
    config.capabilities.includes("account") ||
    config.capabilities.includes("blockchain")
  ) {
    return true;
  }
  return false;
}

export function formatInitAppHint(): string {
  return [
    "Run NeoZip Connect in a terminal (stdio / installed MCP):",
    "  neozip-connect",
    "",
    "The interactive wizard detects incomplete setups and offers to reset if needed.",
    "Subcommands (register, verify, finish) remain for scripting with --json.",
    "",
    "When setup finishes (phase: ready), reload MCP in Cursor Settings.",
  ].join("\n");
}

export async function assertAccountReadyForStartup(
  config: NeoZipMcpConfig
): Promise<void> {
  if (!shouldRequireAccountAtStartup(config)) {
    return;
  }

  if (hasLegacyMcpProfiles()) {
    migrateFromMcpProfileStore();
  }

  const promoted = promoteReadyActiveConnection({
    preferredTokenServiceOrigin: config.tokenServiceUrl ?? undefined,
  });
  if (promoted.promoted) {
    const previous = promoted.previousConnectionId
      ? readConnectionPublicLabel(promoted.previousConnectionId)
      : "incomplete account";
    console.error(
      `[neozip-mcp] Active connection was not ready (${previous}). Using ready account "${promoted.label}".`
    );
  }

  const phase = await resolveConnectionPhase(config.tokenServiceUrl ?? undefined);
  if (phase === "ready") {
    let secrets = readActiveConnectionSecrets();
    if (isAccessTokenExpired(secrets)) {
      // Best-effort: silently renew via the local Data Wallet before failing.
      await ensureFreshTokenServiceToken({
        tokenServiceUrl: config.tokenServiceUrl ?? undefined,
      });
      secrets = readActiveConnectionSecrets();
    }
    if (isAccessTokenExpired(secrets)) {
      const meta = getActiveConnection();
      const lines = [
        "[neozip-mcp] Token Service access token expired.",
        "[neozip-mcp]",
        ...formatTokenReauthGuidance(meta?.email)
          .split("\n")
          .map((line) => (line ? `[neozip-mcp] ${line}` : "[neozip-mcp]")),
      ];
      console.error(lines.join("\n"));
      throw new Error("Token Service access token expired");
    }
    return;
  }

  const report = await buildAccountStatusReport({ probeTokenService: true });
  const meta = getActiveConnection();
  const nextCmd = nextConnectCommand(phase, {
    email: meta?.email,
    phoneE164: meta?.phoneE164,
  });
  const lines: string[] = [
    "[neozip-mcp] NeoZip account is not initialized.",
    `[neozip-mcp] Phase: ${report.phase === "ready" ? phase : report.phase}`,
  ];

  if (report.nextSteps.length) {
    lines.push(`[neozip-mcp] Remaining steps: ${report.nextSteps.join(", ")}`);
  }

  if (nextCmd) {
    lines.push(`[neozip-mcp] Next: ${nextCmd}`);
  }

  lines.push(
    "[neozip-mcp] Installed MCP (stdio) will not start until setup is complete.",
    "[neozip-mcp]",
    ...formatInitAppHint()
      .split("\n")
      .map((line) => (line ? `[neozip-mcp] ${line}` : "[neozip-mcp]"))
  );

  if (process.env.NEOZIP_MCP_STARTUP_SUMMARY !== "false") {
    lines.push("[neozip-mcp]", "[neozip-mcp] Current status:");
    for (const line of formatAccountStatusText(report).split("\n")) {
      lines.push(`[neozip-mcp] ${line}`);
    }
  }

  console.error(lines.join("\n"));
  throw new Error(`Account not ready (phase: ${phase as ConnectionPhase})`);
}
