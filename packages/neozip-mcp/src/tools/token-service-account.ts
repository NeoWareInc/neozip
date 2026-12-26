import { z } from "zod";
import {
  getTokenServiceUrl,
  registerEmail,
  verifyEmailCode,
  type TokenServiceHelperOptions,
} from "neozip-blockchain/token-service";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { maskEmail } from "../connection/core.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

const serverUrlOptions = z
  .object({
    serverUrl: z.string().optional(),
  })
  .optional();

function resolveServerUrl(
  config: NeoZipMcpConfig,
  serverUrl?: string
): string {
  return getTokenServiceUrl({
    serverUrl: serverUrl || config.tokenServiceUrl || undefined,
  });
}

function buildServiceOptions(
  config: NeoZipMcpConfig,
  serverUrl?: string
): TokenServiceHelperOptions {
  const options: TokenServiceHelperOptions = {
    serverUrl: resolveServerUrl(config, serverUrl),
  };
  if (config.debug) options.debug = true;
  return options;
}

async function fetchEmailVerificationStatus(
  email: string,
  serverUrl: string
): Promise<{ verified: boolean; error?: string }> {
  const base = serverUrl.replace(/\/+$/, "");
  const url = `${base}/auth/email-status?email=${encodeURIComponent(email)}`;
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.text();
    return {
      verified: false,
      error: `HTTP ${response.status}: ${body.slice(0, 200)}`,
    };
  }
  const data = (await response.json()) as { verified?: boolean };
  return { verified: Boolean(data.verified) };
}

export const tokenServiceStatusParameters = z.object({
  email: z.string().optional(),
  options: serverUrlOptions,
});

export async function executeTokenServiceStatus(
  args: z.infer<typeof tokenServiceStatusParameters>,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const email = (args.email || config.recipientEmail || "").trim();
    if (!email) {
      return errorResult(
        "Email required. Pass email or run neozip-connect to configure an account."
      );
    }

    const serverUrl = resolveServerUrl(config, args.options?.serverUrl);
    const result = await resourceLimiter.withTimeout(async () => {
      const status = await fetchEmailVerificationStatus(email, serverUrl);
      if (status.error) {
        throw new Error(status.error);
      }

      const lines: string[] = [];
      lines.push("NeoZip Token Service account status");
      lines.push(`Service URL: ${serverUrl}`);
      lines.push(`Email: ${maskEmail(email)}`);
      lines.push(`Verified: ${status.verified ? "yes" : "no"}`);

      if (status.verified) {
        lines.push("");
        lines.push(
          "This email can be used for timestamping after neozip-connect verify and reload MCP."
        );
      } else {
        lines.push("");
        lines.push(
          "Email is not verified. Use token_service_register to send a code, then token_service_verify with the 6-digit code from your email."
        );
      }

      return lines.join("\n");
    }, "token_service_status");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}

export const tokenServiceRegisterParameters = z.object({
  email: z.string(),
  options: serverUrlOptions,
});

export async function executeTokenServiceRegister(
  args: z.infer<typeof tokenServiceRegisterParameters>,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const email = args.email.trim();
    if (!email) {
      return errorResult("Email address is required.");
    }

    const serviceOptions = buildServiceOptions(config, args.options?.serverUrl);
    const result = await resourceLimiter.withTimeout(async () => {
      const response = await registerEmail(email, serviceOptions);
      if (!response.success) {
        throw new Error(response.error || response.message || "Registration failed.");
      }

      const lines: string[] = [];
      lines.push("Verification email sent.");
      lines.push(`Service URL: ${serviceOptions.serverUrl}`);
      lines.push(`Email: ${maskEmail(email)}`);
      if (response.message) lines.push(response.message);
      lines.push("");
      lines.push(
        "Check your inbox for a 6-digit code, then call token_service_verify with the same email and code."
      );

      return lines.join("\n");
    }, "token_service_register");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}

export const tokenServiceVerifyParameters = z.object({
  email: z.string(),
  code: z.string(),
  options: serverUrlOptions,
});

export async function executeTokenServiceVerify(
  args: z.infer<typeof tokenServiceVerifyParameters>,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const email = args.email.trim();
    const code = args.code.trim();
    if (!email) {
      return errorResult("Email address is required.");
    }
    if (!code) {
      return errorResult("Verification code is required.");
    }

    const serviceOptions = buildServiceOptions(config, args.options?.serverUrl);
    const result = await resourceLimiter.withTimeout(async () => {
      const response = await verifyEmailCode(email, code, serviceOptions);
      if (!response.success) {
        throw new Error(response.error || response.message || "Verification failed.");
      }

      const lines: string[] = [];
      lines.push("Email verified successfully.");
      lines.push(`Service URL: ${serviceOptions.serverUrl}`);
      lines.push(`Email: ${maskEmail(email)}`);
      if (response.message) lines.push(response.message);
      lines.push("");
      lines.push(
        "Run neozip-connect verify with this email and code to store credentials, reload MCP, then use compress with timestamp: true or stamp."
      );

      return lines.join("\n");
    }, "token_service_verify");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
