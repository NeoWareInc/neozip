import { z } from "zod";
import { lookupRecipientByEmail } from "../connection/core.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import { requireTokenServiceConfigured } from "../token-service/require-configured.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const lookupRecipientParameters = z.object({
  email: z.string().email(),
  options: z
    .object({
      serverUrl: z.string().optional(),
    })
    .optional(),
});

export async function executeLookupRecipient(
  args: z.infer<typeof lookupRecipientParameters>,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const tsErr = requireTokenServiceConfigured("lookup_recipient", config);
    if (tsErr) return errorResult(tsErr);

    const result = await resourceLimiter.withTimeout(async () => {
      const lookup = await lookupRecipientByEmail(
        args.email,
        config,
        { serverUrl: args.options?.serverUrl }
      );

      return JSON.stringify(
        {
          success: true,
          email: args.email.trim().toLowerCase(),
          identity: lookup.identity.identity,
          identityType: lookup.identity.identityType,
          evmAddress: lookup.evmAddress,
          publicKeyProvisioned: true,
          recipientSuites: lookup.recipientSuites ?? [],
          cryptoProvisionedAt: lookup.cryptoProvisionedAt ?? null,
        },
        null,
        2
      );
    }, "lookup_recipient");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
