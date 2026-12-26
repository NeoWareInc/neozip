import { buildAccountStatusReport } from "./connection/core.js";
import { formatAccountStatusText } from "./connection/core.js";
import { getActiveProfileId, listProfiles } from "./connection/core.js";
import { AuthGuard } from "./security/auth.js";
import {
  buildWalletConfigStatusReport,
  formatWalletConfigStatusText,
} from "./tools/wallet-config-status.js";
import type { NeoZipMcpConfig } from "./types/index.js";

function startupSummaryEnabled(): boolean {
  return process.env.NEOZIP_MCP_STARTUP_SUMMARY !== "false";
}

/** Log wallet + account summary to stderr on every MCP start (stdio-safe). */
export async function logStartupSummary(config: NeoZipMcpConfig): Promise<void> {
  if (!startupSummaryEnabled()) return;

  const auth = new AuthGuard(config);
  const hasAccountCapability = config.capabilities.includes("account");
  const hasProfiles =
    listProfiles().length > 0 || getActiveProfileId() != null;

  const blocks: string[] = [
    "[neozip-mcp] Startup configuration summary",
    "======================================",
    formatWalletConfigStatusText(buildWalletConfigStatusReport(config, auth)),
  ];

  if (hasAccountCapability || hasProfiles) {
    const accountReport = await buildAccountStatusReport({
      probeTokenService: true,
    });
    blocks.push(formatAccountStatusText(accountReport));

    if (accountReport.phase !== "ready") {
      if (hasAccountCapability) {
        blocks.push(
          "Account setup: run `neozip-connect` (interactive wizard) in a terminal, or use account_initialize / nextSteps tools after MCP is running (if NEOZIP_MCP_REQUIRE_ACCOUNT=false)."
        );
      } else {
        blocks.push(
          "Account setup tools are disabled. Add 'account' to NEOZIP_MCP_CAPABILITIES, set NEOZIP_MCP_REQUIRE_ACCOUNT=true, run `neozip-connect`, then reload MCP."
        );
      }
    }
  } else {
    blocks.push(
      "NeoZip connection: none (~/.neozip/connection/). Run `neozip-connect` before starting MCP, or add capability 'account'. With default `auto` capabilities, blockchain tools appear after connect is ready and MCP is reloaded."
    );
  }

  console.error(blocks.join("\n\n"));
}
