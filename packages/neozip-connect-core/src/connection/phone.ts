import { fetchCoordinatorConfigParsed } from "./coordinator.js";
import type { ConnectionPublicMeta } from "./types.js";

export function isPhoneVerified(meta: ConnectionPublicMeta): boolean {
  return meta.phoneVerifiedAt != null;
}

export function validatePhoneE164(phoneE164: string): void {
  const phone = phoneE164.trim();
  if (!phone.startsWith("+") || phone.length < 8) {
    throw new Error(
      "Phone number must be in E.164 format (e.g. +14155551234)."
    );
  }
}

export async function coordinatorRequiresPhone(origin: string): Promise<boolean> {
  const config = await fetchCoordinatorConfigParsed(origin);
  return config?.cryptoRequirePhoneVerified ?? false;
}

export async function needsPhoneVerification(
  meta: ConnectionPublicMeta,
  origin: string
): Promise<boolean> {
  if (isPhoneVerified(meta)) return false;
  return coordinatorRequiresPhone(origin);
}
