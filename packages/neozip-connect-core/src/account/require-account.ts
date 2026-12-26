import { computeConnectionPhase, nextConnectCommand } from "../connection/phase.js";
import {
  getActiveConnection,
  readActiveConnectionSecrets,
} from "../connection/store.js";
import {
  formatTokenReauthGuidance,
  isAccessTokenExpired,
} from "../connection/token-auth.js";

export async function requireAccountReady(context: string): Promise<string | null> {
  const phase = computeConnectionPhase();
  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();

  if (secrets?.accessToken?.trim() && isAccessTokenExpired(secrets)) {
    return [
      `${context} requires a valid Token Service access token.`,
      formatTokenReauthGuidance(meta?.email),
    ].join("\n\n");
  }

  if (phase !== "ready") {
    const nextCmd = nextConnectCommand(phase, {
      email: meta?.email,
      phoneE164: meta?.phoneE164,
    });
    const parts = [
      `${context} requires a fully initialized NeoZip account (phase: ${phase}).`,
    ];
    if (nextCmd) parts.push(`Run: ${nextCmd}`);
    parts.push("Reload MCP after setup so credentials load into this session.");
    return parts.join(" ");
  }

  return null;
}
