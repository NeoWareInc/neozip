/**
 * neozip connect fund — request native gas for the local Data Wallet from the
 * Token Service funding API.
 *
 * The Token Service sends a small fixed grant (policy-defined, e.g. 0.001 ETH,
 * 4-hour cooldown) to the user's primary linked Data Wallet so on-chain
 * operations can pay for gas. The recipient is chosen server-side from the
 * account's primary wallet link — the client cannot redirect funds.
 *
 * Actions:
 *   policy   Show the grant size/cooldown for a chain (no auth).
 *   status   Show eligibility + recent grants (Bearer).
 *   request  Request a grant to the Data Wallet (Bearer). [default]
 */
import { getChainIdByName } from "neozip-blockchain";
import {
  FundingUnavailableError,
  getFundingPolicy,
  getFundingStatus,
  requestFundingGrant,
  type FundingPolicy,
  type FundingRequestResult,
  type FundingStatusResult,
} from "neozip-blockchain/token-service";
import {
  PRODUCTION_TOKEN_SERVICE_CHAIN_ID,
  resolveTokenServiceOrigin,
} from "./origin.js";
import { resolveNetwork } from "./cli-prefs.js";
import { ensureFreshTokenServiceToken } from "./wallet-login.js";
import {
  applyActiveConnectionToEnv,
  getActiveConnection,
  readActiveConnectionSecrets,
} from "./store.js";
import { connectCommand } from "../product.js";

const FAUCET_HINT =
  "Or get testnet ETH from https://www.coinbase.com/faucets/base-ethereum-sepolia-faucet";

/** Typical Token Service grant size — balances below this cannot reliably pay for gas. */
const LOW_BALANCE_ETH = 0.001;

/** True when the wallet likely needs a funding grant before on-chain operations. */
export function isLowWalletBalance(balanceEth: string | number): boolean {
  const n = typeof balanceEth === "number" ? balanceEth : Number.parseFloat(balanceEth);
  return Number.isFinite(n) && n < LOW_BALANCE_ETH;
}

/** One-line hint for blockchain summaries and insufficient-balance errors. */
export function formatLowBalanceFundingHint(): string {
  return `Low balance — request gas from the Token Service: ${connectCommand()} fund`;
}

export type FundAction = "request" | "status" | "policy";

export interface FundCliResult {
  success: boolean;
  action: FundAction;
  network: string;
  chainId: number | null;
  recipientAddress?: string | null;
  message: string;
  nextCommand?: string;
  policy?: FundingPolicy;
  status?: FundingStatusResult;
  grant?: FundingRequestResult;
}

export interface FundCliInput {
  action?: FundAction;
  network?: string;
  chainId?: number;
  tokenServiceUrl?: string;
}

function resolveChain(input: FundCliInput): { chainId: number | null; network: string } {
  if (typeof input.chainId === "number" && Number.isFinite(input.chainId)) {
    return { chainId: input.chainId, network: input.network?.trim() || "" };
  }
  const network = resolveNetwork(input.network);
  const chainId = getChainIdByName(network);
  return { chainId: chainId ?? null, network };
}

export async function connectFund(input: FundCliInput): Promise<FundCliResult> {
  const action: FundAction = input.action ?? "request";
  const origin = resolveTokenServiceOrigin(input.tokenServiceUrl);
  const { chainId, network } = resolveChain(input);

  if (chainId == null) {
    return {
      success: false,
      action,
      network,
      chainId: null,
      message: network
        ? `Unknown network "${network}". Pass --chain <id> or a supported --network name.`
        : "Could not resolve a chain. Pass --chain <id> or --network <name>.",
    };
  }

  if (chainId === PRODUCTION_TOKEN_SERVICE_CHAIN_ID) {
    return {
      success: false,
      action,
      network: network || "base-mainnet",
      chainId,
      message:
        `Mainnet funding is not available. Add ETH on Base to your Data Wallet, then stamp or mint. For testnet gas: ${connectCommand()} fund --network base-sepolia (local Token Service only).`,
    };
  }

  if (action === "policy") {
    try {
      const res = await getFundingPolicy(origin, chainId);
      return {
        success: true,
        action,
        network: res.network || network,
        chainId: res.chainId,
        policy: res.policy,
        message: res.policy.enabled
          ? `Funding is available on ${res.network || network} (chain ${res.chainId}): ${res.policy.grantEth} per grant, ${res.policy.cooldownHours}h cooldown.`
          : `Funding is not enabled on ${res.network || network} (chain ${res.chainId}).`,
      };
    } catch (err) {
      return fundError(action, network, chainId, err);
    }
  }

  // status + request both require a Bearer token. Renew silently if possible.
  await ensureFreshTokenServiceToken({ tokenServiceUrl: input.tokenServiceUrl });
  applyActiveConnectionToEnv();
  const secrets = readActiveConnectionSecrets();
  const accessToken = secrets?.accessToken?.trim();
  const meta = getActiveConnection();
  const recipientAddress = meta?.evmAddress ?? null;

  if (!accessToken) {
    return {
      success: false,
      action,
      network,
      chainId,
      recipientAddress,
      message:
        `No Token Service access token. Run ${connectCommand()} to set up an account, then retry.`,
      nextCommand: `${connectCommand()}`,
    };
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
      return {
        success: true,
        action,
        network,
        chainId,
        recipientAddress: status.recipientAddress ?? recipientAddress,
        status,
        message: lines.join("\n"),
        nextCommand: status.enabled ? `${connectCommand()} fund` : undefined,
      };
    } catch (err) {
      return fundError(action, network, chainId, err, recipientAddress);
    }
  }

  // action === "request"
  try {
    const grant = await requestFundingGrant(origin, accessToken, chainId);
    if (grant.success) {
      const where = grant.recipientAddress || recipientAddress || "your Data Wallet";
      const tx = grant.transactionHash ? ` (tx ${grant.transactionHash})` : "";
      return {
        success: true,
        action,
        network,
        chainId,
        recipientAddress: grant.recipientAddress || recipientAddress,
        grant,
        message: `Sent ${grant.amountEth} to ${where}${tx}. Status: ${grant.status}.`,
      };
    }
    // Server-side refusal (cooldown, no wallet, low treasury, …).
    return {
      success: false,
      action,
      network,
      chainId,
      recipientAddress: grant.recipientAddress || recipientAddress,
      grant,
      message: grant.error ?? `Funding request failed (${grant.errorCode ?? "unknown"}).`,
      nextCommand:
        grant.errorCode === "NO_DATA_WALLET" ? `${connectCommand()}` : undefined,
    };
  } catch (err) {
    return fundError(action, network, chainId, err, recipientAddress);
  }
}

function fundError(
  action: FundAction,
  network: string,
  chainId: number,
  err: unknown,
  recipientAddress?: string | null
): FundCliResult {
  if (err instanceof FundingUnavailableError) {
    return {
      success: false,
      action,
      network,
      chainId,
      recipientAddress,
      message: `This Token Service does not offer wallet funding. ${FAUCET_HINT}`,
    };
  }
  return {
    success: false,
    action,
    network,
    chainId,
    recipientAddress,
    message: err instanceof Error ? err.message : String(err),
  };
}

export function formatFundResult(res: FundCliResult): string {
  const lines: string[] = [res.message];
  if (res.nextCommand) lines.push(`Next: ${res.nextCommand}`);
  return lines.join("\n");
}
