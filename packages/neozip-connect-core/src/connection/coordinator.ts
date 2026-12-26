import {
  WRAP_AEAD,
  WRAP_FORMAT_VERSION,
  WRAP_IV_LEN,
  WRAP_KDF_INFO,
  WRAP_KDF_SALT_LEN,
} from "../constants/wallet-identity.js";
import { normalizeTokenServiceOrigin } from "./origin.js";
import { tokenServiceUrlFromEnv } from "../product.js";

export interface CoordinatorWrapConfig {
  wrapFormatVersion: number;
  wrapKdfInfo: string;
  wrapAead: string;
  wrapKdfSaltLen: number;
  wrapIvLen: number;
}

export interface CoordinatorConfigParsed {
  cryptoRequirePhoneVerified: boolean;
  walletGatedIdentityKey: boolean;
  walletEncryptedIdentityKey: CoordinatorWrapConfig | null;
}

function normalizeUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

export async function fetchCoordinatorConfigParsed(
  baseUrl: string
): Promise<CoordinatorConfigParsed | null> {
  const url = normalizeUrl(baseUrl);
  let res: Response;
  try {
    res = await fetch(`${url}/crypto/coordinator-config`, { method: "GET" });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) return null;
  try {
    const data = (await res.json()) as Record<string, unknown>;
    const wrap = data.walletEncryptedIdentityKey as Record<string, unknown> | undefined;
    return {
      cryptoRequirePhoneVerified: Boolean(data.cryptoRequirePhoneVerified),
      walletGatedIdentityKey: Boolean(data.walletGatedIdentityKey),
      walletEncryptedIdentityKey: wrap
        ? {
            wrapFormatVersion: Number(wrap.wrapFormatVersion),
            wrapKdfInfo: String(wrap.wrapKdfInfo ?? ""),
            wrapAead: String(wrap.wrapAead ?? ""),
            wrapKdfSaltLen: Number(wrap.wrapKdfSaltLen),
            wrapIvLen: Number(wrap.wrapIvLen),
          }
        : null,
    };
  } catch {
    return null;
  }
}

export function assertCoordinatorWrapSupported(
  config: CoordinatorConfigParsed | null
): void {
  if (!config?.walletEncryptedIdentityKey) {
    return;
  }
  const w = config.walletEncryptedIdentityKey;
  if (w.wrapFormatVersion !== WRAP_FORMAT_VERSION) {
    throw new Error(
      `Unsupported wrapFormatVersion ${w.wrapFormatVersion} (client supports ${WRAP_FORMAT_VERSION}).`
    );
  }
  if (w.wrapAead !== WRAP_AEAD) {
    throw new Error(`Unsupported wrapAead ${w.wrapAead} (client supports ${WRAP_AEAD}).`);
  }
  if (w.wrapKdfInfo !== WRAP_KDF_INFO) {
    throw new Error(`Unsupported wrapKdfInfo (client expects ${WRAP_KDF_INFO}).`);
  }
  if (w.wrapKdfSaltLen !== WRAP_KDF_SALT_LEN) {
    throw new Error(`Unsupported wrapKdfSaltLen (client expects ${WRAP_KDF_SALT_LEN}).`);
  }
  if (w.wrapIvLen !== WRAP_IV_LEN) {
    throw new Error(`Unsupported wrapIvLen (client expects ${WRAP_IV_LEN}).`);
  }
}

export async function probeTokenServiceReachable(baseUrl: string): Promise<boolean> {
  try {
    const parsed = await fetchCoordinatorConfigParsed(baseUrl);
    return parsed !== null;
  } catch {
    return false;
  }
}

export function coordinatorBaseUrl(serverUrl?: string): string {
  const url = serverUrl?.trim() || tokenServiceUrlFromEnv();
  if (!url) {
    throw new Error("Token Service URL is required");
  }
  return normalizeTokenServiceOrigin(url);
}
