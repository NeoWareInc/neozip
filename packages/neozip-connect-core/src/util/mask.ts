import { spkiBase64ToRawHex } from "../archive/recipient-lookup.js";

export function maskEmail(email: string): string {
  const normalized = email.trim();
  const at = normalized.indexOf("@");
  if (at <= 0) return "***";
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at);
  if (local.length <= 2) return `${local[0] ?? ""}***${domain}`;
  return `${local.slice(0, 2)}***${domain}`;
}

/** Short fingerprint for X25519 SPKI (base64) or 64-char raw hex. */
export function maskPublicKey(spkiOrHex: string): string {
  const trimmed = spkiOrHex.trim();
  let rawHex: string;
  try {
    if (/^[0-9a-fA-F]{64}$/.test(trimmed.replace(/^0x/i, ""))) {
      rawHex = trimmed.replace(/^0x/i, "").toLowerCase();
    } else {
      rawHex = spkiBase64ToRawHex(trimmed);
    }
  } catch {
    return "invalid";
  }
  return `${rawHex.slice(0, 8)}…`;
}
