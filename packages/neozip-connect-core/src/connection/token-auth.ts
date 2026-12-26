import type { ConnectionSecrets } from "./types.js";
import { resolveTokenServiceOrigin } from "./origin.js";
import { getActiveConnection } from "./store.js";
import { connectCommand, supportsTokenRefresh } from "../product.js";

/** Grace period before stored expiry to avoid edge-of-window 401s. */
const TOKEN_EXPIRY_GRACE_MS = 60_000;

export function parseAccessTokenExpiry(
  parsed: Record<string, unknown>
): number | null {
  const expiresAt = parsed.expiresAt;
  if (typeof expiresAt === "number" && Number.isFinite(expiresAt)) {
    return expiresAt > 1e12 ? expiresAt : expiresAt * 1000;
  }
  const expiresIn = parsed.expiresIn;
  if (typeof expiresIn === "number" && Number.isFinite(expiresIn)) {
    return Date.now() + expiresIn * 1000;
  }
  return null;
}

export function isAccessTokenExpired(
  secrets: Pick<ConnectionSecrets, "accessTokenExpiresAt"> | null | undefined,
  now = Date.now()
): boolean {
  const expiresAt = secrets?.accessTokenExpiresAt;
  if (expiresAt == null) return false;
  return now >= expiresAt - TOKEN_EXPIRY_GRACE_MS;
}

export function formatTokenReauthGuidance(email?: string | null): string {
  const normalized = email?.trim().toLowerCase();
  if (supportsTokenRefresh()) {
    const refreshCmd = normalized
      ? `${connectCommand()} refresh --email ${normalized}`
      : `${connectCommand()} refresh`;
    return [
      "Token Service access token expired or rejected.",
      "Refresh it (a 6-digit code is emailed to you):",
      `  ${refreshCmd}`,
      `  ${refreshCmd} --code 123456`,
      "When the refresh completes, reload MCP in Cursor Settings if you use it.",
    ].join("\n");
  }
  const lines = [
    "Token Service access token expired or rejected.",
    "Re-authenticate in a terminal:",
  ];
  if (normalized) {
    lines.push(`  ${connectCommand()} register --email ${normalized} --resend`);
    lines.push(`  ${connectCommand()} verify --email ${normalized} --code 123456`);
  } else {
    lines.push(`  ${connectCommand()}`);
  }
  lines.push("When verification completes, reload MCP in Cursor Settings.");
  return lines.join("\n");
}

export interface MembershipGuidanceOptions {
  amountUsd?: number;
  hint?: string | null;
  origin?: string | null;
}

/** Guidance when Token Service annual membership is required (HTTP 402). */
export function formatMembershipRequiredGuidance(
  options?: MembershipGuidanceOptions | string | null
): string {
  const opts: MembershipGuidanceOptions =
    typeof options === "string" || options == null ? { origin: options } : options;
  const amount = opts.amountUsd ?? 10;
  const origin = resolveTokenServiceOrigin(
    opts.origin || getActiveConnection()?.tokenServiceOrigin
  );
  return [
    `Token Service membership required ($${amount}/year) to stamp and prepare-mint on this service.`,
    "Pay once per Token Service. After it expires you keep verify, wallet, and status access; create stays gated until you renew.",
    "Start checkout:",
    `  ${connectCommand()} membership checkout`,
    `  curl -X POST -H "Authorization: Bearer $TOKEN" ${origin}/membership/checkout`,
    "Open the returned URL to complete Stripe Checkout. Then re-run your neozip command.",
    opts.hint?.trim() ? `Server hint: ${opts.hint.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function isMembershipRequiredError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { name?: string; status?: number };
  return rec.name === "MembershipRequiredError" || rec.status === 402;
}

export function formatCaughtTokenServiceError(
  err: unknown,
  origin?: string | null
): string {
  if (isMembershipRequiredError(err)) {
    return formatMembershipRequiredGuidance(origin);
  }
  return err instanceof Error ? err.message : String(err);
}

/** User-facing message for Token Service auth failures (401/403) or membership (402). */
export function tokenServiceAuthErrorMessage(
  status: number,
  email?: string | null,
  origin?: string | null
): string | null {
  if (status === 402) {
    return formatMembershipRequiredGuidance(origin);
  }
  if (status !== 401 && status !== 403) return null;
  return formatTokenReauthGuidance(email);
}

/**
 * Prefer membership / auth guidance for HTTP errors from Token Service.
 * Returns null when status is not a known client guidance status.
 */
export function tokenServiceHttpErrorGuidance(
  status: number,
  email?: string | null,
  errorCode?: string | null,
  options?: MembershipGuidanceOptions
): string | null {
  if (status === 402 || errorCode === "MEMBERSHIP_REQUIRED") {
    return formatMembershipRequiredGuidance(options);
  }
  return tokenServiceAuthErrorMessage(status, email);
}
