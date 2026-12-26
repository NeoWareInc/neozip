import type { AccountStatusReport } from "./types.js";
import { connectCommand } from "../product.js";

function formatExpiry(expiresAt: number): string {
  const deltaMs = expiresAt - Date.now();
  const abs = Math.abs(deltaMs);
  const minutes = Math.round(abs / 60_000);
  const hours = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);
  let rel: string;
  if (abs < 3_600_000) rel = `${minutes} min`;
  else if (abs < 86_400_000) rel = `${hours} hr`;
  else rel = `${days} day${days === 1 ? "" : "s"}`;
  const when = new Date(expiresAt).toISOString();
  return deltaMs >= 0 ? `in ${rel} (${when})` : `${rel} ago (${when})`;
}

export function formatAccountStatusText(report: AccountStatusReport): string {
  const lines: string[] = [];
  lines.push("NeoZip account status");
  lines.push(`Phase: ${report.phase}`);
  lines.push(`Token Service: ${report.tokenServiceUrl}`);
  if (report.network) {
    const chain =
      report.chainId != null ? ` (${report.chainId})` : "";
    lines.push(`Network: ${report.network}${chain}`);
  }
  if (report.membership) {
    const m = report.membership;
    if (!m.required) {
      lines.push("Membership: not required");
    } else if (m.active) {
      lines.push(
        `Membership: active${m.expiresAt ? ` until ${m.expiresAt}` : ""} ($${m.amountUsd}/year)`
      );
    } else {
      lines.push(
        `Membership: required · ${m.status} · $${m.amountUsd}/year — run: ${connectCommand()} membership checkout`
      );
    }
  }
  if (report.tokenServiceReachable != null) {
    lines.push(
      `Token Service reachable: ${report.tokenServiceReachable ? "yes" : "no"}`
    );
  }
  if (report.tokenExpired) {
    lines.push(`Access token: EXPIRED — run ${connectCommand()} refresh`);
  } else if (report.tokenExpiresAt != null) {
    lines.push(`Access token: valid (expires ${formatExpiry(report.tokenExpiresAt)})`);
  }
  if (report.activeProfileId) {
    lines.push(`Active profile: ${report.activeProfileId}`);
  }
  if (report.profile) {
    lines.push(`Label: ${report.profile.label}`);
    if (report.profile.email) lines.push(`Email: ${report.profile.email}`);
    if (report.profile.evmAddress) {
      lines.push(`EVM address: ${report.profile.evmAddress}`);
    }
    if (report.profile.walletId != null) {
      lines.push(`Wallet ID: ${report.profile.walletId}`);
    }
    if (report.profile.identityKeyId != null) {
      lines.push(`Identity key ID: ${report.profile.identityKeyId}`);
    }
    if (report.profile.x25519Fingerprint) {
      lines.push(`X25519 fingerprint: ${report.profile.x25519Fingerprint}`);
    }
  }
  if (report.nextSteps.length) {
    lines.push(`Next steps: ${report.nextSteps.join(", ")}`);
  }
  if (report.reloadRequired) {
    lines.push(
      "Reload MCP in Cursor so the active connection credentials are loaded into this session."
    );
  }
  return lines.join("\n");
}
