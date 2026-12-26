import { getTokenServiceUrl } from "neozip-blockchain/token-service";
import { TOKEN_SERVICE_RECIPIENT_IDENTITY_TYPE } from "../constants/wallet-identity.js";
import type { ConnectionConfig } from "../product.js";

export interface ResolvedIdentity {
  identity: string;
  identityType: string;
  address: string;
  publicKeyHex: string;
  keyFormat: string;
}

export function spkiBase64ToRawHex(spkiBase64: string): string {
  const spkiDer = Buffer.from(spkiBase64, "base64");
  if (spkiDer.length !== 44) {
    throw new Error(
      `Unexpected SPKI DER length ${spkiDer.length}, expected 44 bytes for X25519`
    );
  }
  return spkiDer.subarray(12).toString("hex");
}

export interface RecipientLookupResult {
  identity: ResolvedIdentity;
  evmAddress: string;
  recipientSuites?: string[];
  cryptoProvisionedAt?: string;
}

export interface LookupRecipientOptions {
  serverUrl?: string;
}

export function resolveTokenServiceBaseUrl(
  config: ConnectionConfig,
  serverUrl?: string
): string {
  return getTokenServiceUrl({
    serverUrl: serverUrl || config.tokenServiceUrl || undefined,
  }).replace(/\/+$/, "");
}

export async function lookupRecipientByEmail(
  email: string,
  config: ConnectionConfig,
  options?: LookupRecipientOptions
): Promise<RecipientLookupResult> {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed.includes("@")) {
    throw new Error(`Invalid recipient email: ${email}`);
  }

  const baseUrl = resolveTokenServiceBaseUrl(config, options?.serverUrl);
  const url = `${baseUrl}/crypto/public?email=${encodeURIComponent(trimmed)}`;
  const response = await fetch(url, { method: "GET" });
  const data = (await response.json()) as {
    success?: boolean;
    error?: string;
    crypto?: {
      evmAddress?: string;
      x25519PublicKey?: string;
      cryptoProvisionedAt?: string;
      recipientSuites?: string[];
    };
  };

  if (!response.ok || !data.success || !data.crypto?.x25519PublicKey) {
    throw new Error(
      data.error ||
        `No public key found for ${trimmed} (HTTP ${response.status})`
    );
  }

  const publicKeyHex = spkiBase64ToRawHex(data.crypto.x25519PublicKey);

  return {
    identity: {
      identity: trimmed,
      identityType: TOKEN_SERVICE_RECIPIENT_IDENTITY_TYPE,
      address: data.crypto.evmAddress || "",
      publicKeyHex,
      keyFormat: "x25519",
    },
    evmAddress: data.crypto.evmAddress || "",
    recipientSuites: data.crypto.recipientSuites,
    cryptoProvisionedAt: data.crypto.cryptoProvisionedAt,
  };
}

export async function resolveRecipientsFromEmails(
  emails: string[],
  config: ConnectionConfig,
  options?: LookupRecipientOptions
): Promise<ResolvedIdentity[]> {
  const seen = new Set<string>();
  const recipients: ResolvedIdentity[] = [];

  for (const email of emails) {
    const normalized = email.trim().toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    const { identity } = await lookupRecipientByEmail(normalized, config, options);
    recipients.push(identity);
  }

  return recipients;
}
