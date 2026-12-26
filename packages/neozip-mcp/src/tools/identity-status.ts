import { z } from "zod";
import { getTokenServiceUrl } from "neozip-blockchain/token-service";
import { fetchCryptoSelf } from "../connection/core.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { maskEmail, maskPublicKey } from "../connection/core.js";
import { ensureTokenServiceConfigured } from "../token-service/require-configured.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const identityStatusParameters = z.object({
  options: z
    .object({
      serverUrl: z.string().optional(),
      format: z.enum(["text", "json"]).optional(),
    })
    .optional(),
});

export interface IdentityStatusReport {
  tokenServiceUrl: string;
  accessTokenConfigured: boolean;
  envIdentityHexConfigured: boolean;
  configuredRecipientEmail: string | null;
  cryptoSelf: {
    ok: boolean;
    httpStatus?: number;
    error?: string;
    hint?: string;
    email?: string;
    walletId?: number;
    identityKeyId?: number | null;
    evmAddress?: string;
    x25519Fingerprint?: string;
    cryptoProvisionedAt?: string | null;
    recipientSuites?: string[];
    emailMismatchWarning?: string;
  };
  recipientDecryptReady: boolean;
  recipientDecryptPath: "env-hex" | "wallet+token" | null;
}

export function buildIdentityStatusReport(
  config: NeoZipMcpConfig,
  cryptoSelfResult: Awaited<ReturnType<typeof fetchCryptoSelf>>
): IdentityStatusReport {
  const tokenServiceUrl = getTokenServiceUrl({
    serverUrl: config.tokenServiceUrl || undefined,
  });
  const accessTokenConfigured = Boolean(config.tokenServiceAccessToken?.trim());
  const envIdentityHexConfigured = Boolean(config.identityPrivateKeyHex?.trim());

  let recipientDecryptPath: IdentityStatusReport["recipientDecryptPath"] = null;
  if (envIdentityHexConfigured) {
    recipientDecryptPath = "env-hex";
  } else if (accessTokenConfigured && config.walletKey?.trim()) {
    recipientDecryptPath = "wallet+token";
  }

  const report: IdentityStatusReport = {
    tokenServiceUrl,
    accessTokenConfigured,
    envIdentityHexConfigured,
    configuredRecipientEmail: config.recipientEmail
      ? maskEmail(config.recipientEmail)
      : null,
    cryptoSelf: { ok: false },
    recipientDecryptReady: false,
    recipientDecryptPath,
  };

  if (!accessTokenConfigured) {
    report.cryptoSelf = {
      ok: false,
      error:
        "NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN not set. Use token_service_verify, then add the Bearer token to MCP env.",
    };
    report.recipientDecryptReady = envIdentityHexConfigured;
    return report;
  }

  if (!cryptoSelfResult.ok) {
    report.cryptoSelf = {
      ok: false,
      httpStatus: cryptoSelfResult.status || undefined,
      error: cryptoSelfResult.error,
      hint: cryptoSelfResult.hint,
    };
    report.recipientDecryptReady = envIdentityHexConfigured;
    return report;
  }

  const data = cryptoSelfResult.data;
  let emailMismatchWarning: string | undefined;
  if (config.recipientEmail?.trim()) {
    const cfg = config.recipientEmail.trim().toLowerCase();
    const selfEmail = data.email.trim().toLowerCase();
    if (cfg !== selfEmail) {
      emailMismatchWarning = `neozip-connect profile email (${maskEmail(config.recipientEmail)}) does not match Token Service account (${maskEmail(data.email)})`;
    }
  }

  report.cryptoSelf = {
    ok: true,
    httpStatus: 200,
    email: maskEmail(data.email),
    walletId: data.walletId,
    identityKeyId: data.identityKeyId,
    evmAddress: data.evmAddress,
    x25519Fingerprint: maskPublicKey(data.x25519PublicKey),
    cryptoProvisionedAt: data.cryptoProvisionedAt,
    recipientSuites: data.recipientSuites,
    emailMismatchWarning,
  };

  const identityProvisioned =
    data.identityKeyId != null && data.x25519PublicKey.length > 0;

  report.recipientDecryptReady =
    envIdentityHexConfigured ||
    (identityProvisioned &&
      Boolean(config.walletKey?.trim()) &&
      accessTokenConfigured);

  return report;
}

function formatIdentityStatusText(report: IdentityStatusReport): string {
  const lines: string[] = [];
  lines.push("Token Service identity status");
  lines.push("=============================");
  lines.push(`Service URL: ${report.tokenServiceUrl}`);
  lines.push(
    `Access token: ${report.accessTokenConfigured ? "configured" : "not configured"}`
  );
  lines.push(
    `NEOZIP_IDENTITY_PRIVATE_KEY_HEX: ${report.envIdentityHexConfigured ? "set" : "not set"}`
  );
  if (report.configuredRecipientEmail) {
    lines.push(`Connect profile email: ${report.configuredRecipientEmail}`);
  }

  lines.push("");
  if (!report.cryptoSelf.ok) {
    lines.push("GET /crypto/self: not available");
    if (report.cryptoSelf.error) {
      lines.push(`  Error: ${report.cryptoSelf.error}`);
    }
    if (report.cryptoSelf.hint) {
      lines.push(`  Hint: ${report.cryptoSelf.hint}`);
    }
    if (report.cryptoSelf.httpStatus) {
      lines.push(`  HTTP: ${report.cryptoSelf.httpStatus}`);
    }
  } else {
    lines.push("GET /crypto/self: success");
    lines.push(`  Email: ${report.cryptoSelf.email}`);
    lines.push(`  Wallet ID: ${report.cryptoSelf.walletId}`);
    lines.push(
      `  Identity key ID: ${report.cryptoSelf.identityKeyId ?? "none"}`
    );
    lines.push(`  EVM address: ${report.cryptoSelf.evmAddress}`);
    lines.push(
      `  X25519 fingerprint: ${report.cryptoSelf.x25519Fingerprint}`
    );
    if (report.cryptoSelf.cryptoProvisionedAt) {
      lines.push(`  Provisioned at: ${report.cryptoSelf.cryptoProvisionedAt}`);
    }
    if (report.cryptoSelf.recipientSuites?.length) {
      lines.push(
        `  Recipient suites: ${report.cryptoSelf.recipientSuites.join(", ")}`
      );
    }
    if (report.cryptoSelf.emailMismatchWarning) {
      lines.push(`  Warning: ${report.cryptoSelf.emailMismatchWarning}`);
    }
  }

  lines.push("");
  lines.push(
    `Recipient decrypt ready: ${report.recipientDecryptReady ? "yes" : "no"}`
  );
  if (report.recipientDecryptPath) {
    lines.push(`  Path: ${report.recipientDecryptPath}`);
  }
  lines.push("");
  lines.push("Use wallet_config_status for full MCP env summary.");

  return lines.join("\n");
}

export async function executeIdentityStatus(
  args: z.infer<typeof identityStatusParameters>,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const tsErr = await ensureTokenServiceConfigured("identity_status", config);
    if (tsErr) return errorResult(tsErr);

    const result = await resourceLimiter.withTimeout(async () => {
      const cryptoSelfResult = await fetchCryptoSelf(config, {
        serverUrl: args.options?.serverUrl,
      });
      const report = buildIdentityStatusReport(config, cryptoSelfResult);
      const format = args.options?.format ?? "text";
      if (format === "json") {
        return JSON.stringify({ success: true, ...report }, null, 2);
      }
      return formatIdentityStatusText(report);
    }, "identity_status");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
