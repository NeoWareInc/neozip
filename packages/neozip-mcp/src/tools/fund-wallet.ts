/**
 * fund_wallet — request a small native-gas grant for the local Data Wallet from
 * the NeoZip Token Service funding API.
 *
 * The Token Service sends a fixed, cooldown-limited grant to the account's
 * primary linked Data Wallet; the recipient is chosen server-side and cannot be
 * redirected by the client. Because this spends (testnet) funds, the `request`
 * action is deliberately gated so an AI agent cannot fund a wallet by accident:
 *
 *   - `NEOZIP_MCP_ALLOW_FUNDING` must be enabled in the MCP environment.
 *   - the caller must pass `confirm: true`.
 *   - the target chain must be a testnet, unless
 *     `NEOZIP_MCP_ALLOW_MAINNET_FUNDING` is enabled.
 *
 * `policy` and `status` are read-only and require no gating.
 */
import { z } from "zod";
import * as neoBlockchainNs from "neozip-blockchain";
const neoBlockchain = neoBlockchainNs as any;
import {
  FundingUnavailableError,
  getFundingPolicy,
  getFundingStatus,
  requestFundingGrant,
} from "neozip-blockchain/token-service";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { resolveTokenServiceOrigin } from "../connection/core.js";
import { ensureFreshTokenServiceToken } from "../connection/core.js";
import {
  applyActiveConnectionToEnv,
  getActiveConnection,
  readActiveConnectionSecrets,
} from "../connection/core.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

const { getChainIdByName } = neoBlockchain as {
  getChainIdByName: (name: string) => number | null;
};

/** Testnet chains eligible for funding without an explicit mainnet override. */
export const TESTNET_CHAIN_IDS: ReadonlySet<number> = new Set([
  84532, // Base Sepolia
  11155111, // Ethereum Sepolia
  421614, // Arbitrum Sepolia
]);

export function isTestnetChain(chainId: number): boolean {
  return TESTNET_CHAIN_IDS.has(chainId);
}

const FAUCET_HINT =
  "Or get testnet ETH from https://www.coinbase.com/faucets/base-ethereum-sepolia-faucet";

/** Typical grant size — balances below this cannot reliably pay for gas. */
export const LOW_BALANCE_ETH = 0.001;

export function isLowWalletBalance(balanceEth: string | number): boolean {
  const n = typeof balanceEth === "number" ? balanceEth : Number.parseFloat(balanceEth);
  return Number.isFinite(n) && n < LOW_BALANCE_ETH;
}

/** One-line hint pointing agents/users at the funding tool (no auto-funding). */
export function formatLowBalanceFundingHint(): string {
  return "Low balance — request gas via the fund_wallet tool (action: \"request\", confirm: true; requires NEOZIP_MCP_ALLOW_FUNDING).";
}

function envEnabled(value: string | undefined): boolean {
  const s = value?.trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

export interface FundingGateInput {
  allowFunding: boolean;
  allowMainnetFunding: boolean;
  confirm: boolean;
  chainId: number;
}

export interface FundingGateResult {
  allowed: boolean;
  message?: string;
}

/**
 * Pure gating decision for the `request` action. Kept separate so it can be unit
 * tested without any network or store access.
 */
export function evaluateFundingGate(input: FundingGateInput): FundingGateResult {
  if (!input.allowFunding) {
    return {
      allowed: false,
      message:
        "Funding requests are disabled. Set NEOZIP_MCP_ALLOW_FUNDING=1 in the MCP environment to allow the fund_wallet request action.",
    };
  }
  if (!input.confirm) {
    return {
      allowed: false,
      message:
        "Funding request requires confirm: true. Re-run fund_wallet with { action: \"request\", confirm: true }.",
    };
  }
  if (!isTestnetChain(input.chainId) && !input.allowMainnetFunding) {
    return {
      allowed: false,
      message: `Refusing to fund a non-testnet chain (chainId ${input.chainId}). Set NEOZIP_MCP_ALLOW_MAINNET_FUNDING=1 to override.`,
    };
  }
  return { allowed: true };
}

export const fundWalletParameters = z.object({
  action: z.enum(["policy", "status", "request"]).optional(),
  confirm: z.boolean().optional(),
  options: z
    .object({
      network: z.string().optional(),
      chainId: z.number().optional(),
      serverUrl: z.string().optional(),
    })
    .optional(),
});

function resolveChain(
  args: z.infer<typeof fundWalletParameters>,
  config: NeoZipMcpConfig
): { chainId: number | null; network: string } {
  const chainIdArg = args.options?.chainId;
  if (typeof chainIdArg === "number" && Number.isFinite(chainIdArg)) {
    return { chainId: chainIdArg, network: args.options?.network?.trim() || "" };
  }
  const network = args.options?.network?.trim() || config.network;
  const chainId = getChainIdByName(network);
  return { chainId: chainId ?? null, network };
}

function fundErrorText(err: unknown): string {
  if (err instanceof FundingUnavailableError) {
    return `This Token Service does not offer wallet funding. ${FAUCET_HINT}`;
  }
  return err instanceof Error ? err.message : String(err);
}

export async function executeFundWallet(
  args: z.infer<typeof fundWalletParameters>,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const action = args.action ?? "status";
    const origin = resolveTokenServiceOrigin(args.options?.serverUrl ?? config.tokenServiceUrl ?? undefined);
    const { chainId, network } = resolveChain(args, config);

    if (chainId == null) {
      return errorResult(
        network
          ? `Unknown network "${network}". Pass options.chainId or a supported options.network.`
          : "Could not resolve a chain. Pass options.chainId or options.network."
      );
    }

    return await resourceLimiter.withTimeout(async () => {
      if (action === "policy") {
        try {
          const res = await getFundingPolicy(origin, chainId);
          const lines: string[] = [];
          lines.push(
            res.policy.enabled
              ? `Funding available on ${res.network || network} (chain ${res.chainId}): ${res.policy.grantEth} per grant, ${res.policy.cooldownHours}h cooldown.`
              : `Funding is not enabled on ${res.network || network} (chain ${res.chainId}).`
          );
          if (!isTestnetChain(chainId)) {
            lines.push(
              "Note: this is a non-testnet chain; fund_wallet request needs NEOZIP_MCP_ALLOW_MAINNET_FUNDING=1."
            );
          }
          return successResult(lines.join("\n"));
        } catch (err) {
          return errorResult(fundErrorText(err));
        }
      }

      // status + request both need a Bearer token; renew silently if possible.
      await ensureFreshTokenServiceToken({ tokenServiceUrl: origin });
      applyActiveConnectionToEnv();
      const secrets = readActiveConnectionSecrets();
      const accessToken = secrets?.accessToken?.trim();
      const meta = getActiveConnection();
      const recipientAddress = meta?.evmAddress ?? null;

      if (!accessToken) {
        return errorResult(
          "No Token Service access token. Run neozip-connect to set up an account, then retry."
        );
      }

      if (action === "status") {
        try {
          const status = await getFundingStatus(origin, accessToken, chainId);
          const lines: string[] = [];
          lines.push(
            status.enabled
              ? `Funding enabled on chain ${chainId}.`
              : `Funding not enabled on chain ${chainId}.`
          );
          lines.push(`Data Wallet: ${status.recipientAddress ?? recipientAddress ?? "unknown"}`);
          if (status.lastGrantAt) lines.push(`Last grant: ${status.lastGrantAt}`);
          if (status.nextEligibleAt) {
            lines.push(`Next eligible: ${status.nextEligibleAt}`);
          } else if (status.enabled) {
            lines.push("Eligible now.");
          }
          if (status.enabled) {
            lines.push("");
            lines.push(
              "To request: fund_wallet { action: \"request\", confirm: true } (requires NEOZIP_MCP_ALLOW_FUNDING)."
            );
          }
          return successResult(lines.join("\n"));
        } catch (err) {
          return errorResult(fundErrorText(err));
        }
      }

      // action === "request" — enforce gating before spending anything.
      const gate = evaluateFundingGate({
        allowFunding: envEnabled(process.env.NEOZIP_MCP_ALLOW_FUNDING),
        allowMainnetFunding: envEnabled(process.env.NEOZIP_MCP_ALLOW_MAINNET_FUNDING),
        confirm: args.confirm === true,
        chainId,
      });
      if (!gate.allowed) {
        return errorResult(gate.message ?? "Funding request is not allowed.");
      }

      try {
        const grant = await requestFundingGrant(origin, accessToken, chainId);
        if (grant.success) {
          const where = grant.recipientAddress || recipientAddress || "your Data Wallet";
          const tx = grant.transactionHash ? ` (tx ${grant.transactionHash})` : "";
          return successResult(
            `Sent ${grant.amountEth} to ${where}${tx}. Status: ${grant.status}.`
          );
        }
        return errorResult(
          grant.error ?? `Funding request failed (${grant.errorCode ?? "unknown"}).`
        );
      } catch (err) {
        return errorResult(fundErrorText(err));
      }
    }, "fund_wallet");
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
