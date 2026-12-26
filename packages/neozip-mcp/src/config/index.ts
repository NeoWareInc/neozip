import * as os from "os";
import type { NeoZipMcpConfig } from "../types/index.js";
import { applyActiveProfileToEnv } from "../connection/core.js";
import { readConnectionCredentials } from "../connection/core.js";
import { promoteReadyActiveConnection } from "../connection/core.js";
import { getActiveConnection } from "../connection/core.js";
import { checkNetworkForOrigin } from "../connection/core.js";
import { defaultNetworkNameForTokenServiceOrigin } from "../connection/core.js";
import {
  isAutoCapabilitiesMode,
  resolveCapabilities,
} from "./capabilities.js";

function parseSandboxPaths(raw: string | undefined): string[] {
  const defaults = [process.cwd(), os.homedir()];
  if (!raw) return defaults;
  const custom = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return custom.length > 0 ? custom : defaults;
}

export function loadConfig(): NeoZipMcpConfig {
  // Merge into process.env for subprocess compatibility; config reads connection store directly.
  applyActiveProfileToEnv();
  const rawCaps = process.env.NEOZIP_MCP_CAPABILITIES;
  let creds = readConnectionCredentials();

  if (isAutoCapabilitiesMode(rawCaps)) {
    promoteReadyActiveConnection({
      preferredTokenServiceOrigin: creds.tokenServiceUrl ?? undefined,
    });
    creds = readConnectionCredentials();
  }

  const { capabilities, mode: capabilitiesMode } = resolveCapabilities(rawCaps);

  let walletKeySource: NeoZipMcpConfig["walletKeySource"] = null;
  let walletKey: string | null = null;
  if (creds.walletKey) {
    walletKey = creds.walletKey;
    walletKeySource = "mcp-profile";
  }

  let networkSource: NeoZipMcpConfig["networkSource"] = "default";
  const origin = creds.tokenServiceUrl ?? undefined;
  const storedNetwork = getActiveConnection()?.defaultNetwork?.trim();
  let network =
    storedNetwork || defaultNetworkNameForTokenServiceOrigin(origin);
  const originCheck = checkNetworkForOrigin(network, origin);
  if (!originCheck.ok) {
    network = defaultNetworkNameForTokenServiceOrigin(origin);
  }
  if (process.env.NEOZIP_NETWORK?.trim()) {
    const envNetwork = process.env.NEOZIP_NETWORK.trim();
    const check = checkNetworkForOrigin(envNetwork, origin);
    if (check.ok) {
      networkSource = "env";
      network = envNetwork;
    }
  }

  let recipientEmailSource: NeoZipMcpConfig["recipientEmailSource"] = null;
  let recipientEmail: string | null = null;
  if (creds.recipientEmail) {
    recipientEmail = creds.recipientEmail;
    recipientEmailSource = "mcp-profile";
  }

  return {
    capabilities,
    capabilitiesMode,
    sandboxPaths: parseSandboxPaths(process.env.NEOZIP_MCP_SANDBOX_PATHS),
    rateLimit: parseInt(process.env.NEOZIP_MCP_RATE_LIMIT || "60", 10),
    blockchainRateLimit: parseInt(
      process.env.NEOZIP_MCP_BLOCKCHAIN_RATE_LIMIT || "10",
      10
    ),
    maxFileSize: parseInt(process.env.NEOZIP_MCP_MAX_FILE_SIZE || "524288000", 10),
    maxEntries: parseInt(process.env.NEOZIP_MCP_MAX_ENTRIES || "10000", 10),
    timeoutSeconds: parseInt(process.env.NEOZIP_MCP_TIMEOUT || "300", 10),
    defaultMaxChars: parseInt(process.env.NEOZIP_MCP_DEFAULT_MAX_CHARS || "10000", 10),
    maxReadChars: parseInt(process.env.NEOZIP_MCP_MAX_READ_CHARS || "100000", 10),
    grepMaxMatches: parseInt(process.env.NEOZIP_MCP_GREP_MAX_MATCHES || "100", 10),
    grepMaxSnippetChars: parseInt(
      process.env.NEOZIP_MCP_GREP_MAX_SNIPPET_CHARS || "200",
      10
    ),
    grepMaxFileBytes: parseInt(
      process.env.NEOZIP_MCP_GREP_MAX_FILE_BYTES || "1048576",
      10
    ),
    wikiAllowOriginFetch: process.env.NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH === "true",
    apiKey: process.env.NEOZIP_MCP_API_KEY || null,
    walletKey,
    network,
    tokenServiceUrl: creds.tokenServiceUrl,
    recipientEmail,
    identityPrivateKeyHex:
      process.env.NEOZIP_IDENTITY_PRIVATE_KEY_HEX?.trim() || null,
    tokenServiceAccessToken: creds.tokenServiceAccessToken,
    debug: process.env.NEOZIP_MCP_DEBUG === "true",
    walletKeySource,
    networkSource,
    recipientEmailSource,
    mcpProfileActiveId: creds.connectionId,
  };
}
