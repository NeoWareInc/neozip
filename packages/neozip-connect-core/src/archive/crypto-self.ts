import { resolveTokenServiceBaseUrl } from "./recipient-lookup.js";
import type { ConnectionConfig } from "../product.js";
import { tokenServiceAuthErrorMessage } from "../connection/token-auth.js";
import { getActiveConnection } from "../connection/store.js";
import { connectCommand, getConnectCoreOptions } from "../product.js";

export interface CryptoSelfData {
  userId: number;
  email: string;
  phoneE164: string | null;
  phoneVerified: boolean;
  walletId: number;
  identityKeyId: number | null;
  evmAddress: string;
  x25519PublicKey: string;
  cryptoProvisionedAt: string | null;
  mlkem768PublicKeyB64: string | null;
  recipientSuites: string[];
}

export type FetchCryptoSelfResult =
  | { ok: true; data: CryptoSelfData }
  | { ok: false; status: number; error: string; hint?: string };

export interface FetchCryptoSelfOptions {
  serverUrl?: string;
}

function pickString(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  return typeof v === "string" && v.length > 0 ? v : null;
}

function parseCryptoSelfBody(
  parsed: Record<string, unknown>,
  status: number
): FetchCryptoSelfResult {
  if (parsed.success !== true) {
    const err =
      typeof parsed.error === "string"
        ? parsed.error
        : "Unexpected /crypto/self response";
    const hint =
      typeof parsed.hint === "string" ? parsed.hint : undefined;
    return { ok: false, status, error: err, hint };
  }

  const cryptoRaw = parsed.crypto;
  if (!cryptoRaw || typeof cryptoRaw !== "object") {
    return { ok: false, status, error: "crypto/self missing crypto object" };
  }

  const c = cryptoRaw as Record<string, unknown>;
  const walletId =
    typeof c.walletId === "number" ? c.walletId : Number(c.walletId);
  const identityKeyIdRaw = c.identityKeyId;
  const identityKeyId =
    typeof identityKeyIdRaw === "number"
      ? identityKeyIdRaw
      : identityKeyIdRaw == null
        ? null
        : Number.isFinite(Number(identityKeyIdRaw))
          ? Number(identityKeyIdRaw)
          : null;

  const evmAddress = pickString(c, "evmAddress");
  const x25519PublicKey = pickString(c, "x25519PublicKey");
  if (!Number.isFinite(walletId) || !evmAddress || !x25519PublicKey) {
    return { ok: false, status, error: "crypto/self crypto object incomplete" };
  }

  const recipientSuites = Array.isArray(c.recipientSuites)
    ? (c.recipientSuites as unknown[]).filter(
        (s): s is string => typeof s === "string"
      )
    : [];

  return {
    ok: true,
    data: {
      userId:
        typeof parsed.userId === "number"
          ? parsed.userId
          : Number(parsed.userId),
      email: typeof parsed.email === "string" ? parsed.email : "",
      phoneE164:
        typeof parsed.phoneE164 === "string" ? parsed.phoneE164 : null,
      phoneVerified: parsed.phoneVerified === true,
      walletId,
      identityKeyId,
      evmAddress,
      x25519PublicKey,
      cryptoProvisionedAt:
        typeof c.cryptoProvisionedAt === "string"
          ? c.cryptoProvisionedAt
          : null,
      mlkem768PublicKeyB64:
        typeof c.mlkem768PublicKeyB64 === "string"
          ? c.mlkem768PublicKeyB64
          : null,
      recipientSuites,
    },
  };
}

export async function fetchCryptoSelf(
  config: ConnectionConfig,
  options?: FetchCryptoSelfOptions
): Promise<FetchCryptoSelfResult> {
  const accessToken = config.tokenServiceAccessToken?.trim();
  if (!accessToken) {
    return {
      ok: false,
      status: 0,
      error:
        "NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN not configured. Complete token_service_verify and set the token in MCP env.",
    };
  }

  const baseUrl = resolveTokenServiceBaseUrl(config, options?.serverUrl);
  const response = await fetch(`${baseUrl}/crypto/self`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const ct = response.headers.get("content-type") || "";
  if (!ct.includes("json")) {
    return {
      ok: false,
      status: response.status,
      error: `Token Service returned non-JSON (HTTP ${response.status})`,
    };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = (await response.json()) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      status: response.status,
      error: `Invalid JSON from Token Service (HTTP ${response.status})`,
    };
  }

  if (response.status === 404) {
    const err =
      typeof parsed.error === "string"
        ? parsed.error
        : "Identity key not found";
    const hint =
      typeof parsed.hint === "string" ? parsed.hint : undefined;
    return { ok: false, status: 404, error: err, hint };
  }

  if (!response.ok) {
    const err =
      typeof parsed.error === "string"
        ? parsed.error
        : `HTTP ${response.status}`;
    const authHint = tokenServiceAuthErrorMessage(
      response.status,
      getActiveConnection()?.email
    );
    return {
      ok: false,
      status: response.status,
      error: authHint ?? err,
      hint: authHint
        ? `Re-run ${connectCommand()} verify${getConnectCoreOptions().product === "mcp" ? ", then reload MCP" : ""}.`
        : undefined,
    };
  }

  return parseCryptoSelfBody(parsed, response.status);
}
