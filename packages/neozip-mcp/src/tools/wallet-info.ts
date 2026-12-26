import { z } from "zod";
import { ethers } from "ethers";
import * as neoBlockchainNs from "neozip-blockchain";
const neoBlockchain = neoBlockchainNs as any;
const { getNetworkByName, getChainIdByName, getSupportedNetworkNames } = neoBlockchain as any;
import { AuthGuard } from "../security/auth.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import { formatLowBalanceFundingHint, isLowWalletBalance } from "./fund-wallet.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const walletInfoParameters = z.object({
  options: z
    .object({
      network: z.string().optional(),
    })
    .optional(),
});

export async function executeWalletInfo(
  args: z.infer<typeof walletInfoParameters>,
  auth: AuthGuard,
  resourceLimiter: ResourceLimiter,
  defaultNetwork: string
): Promise<ToolResult> {
  try {
    const result = await resourceLimiter.withTimeout(async () => {
      const network = args.options?.network || defaultNetwork;
      const lines: string[] = [];

      lines.push("Wallet & Network Status");
      lines.push("=======================");
      lines.push(`Network: ${network}`);

      const chainId = getChainIdByName(network);
      if (chainId) {
        lines.push(`Chain ID: ${chainId}`);
      }

      const contractConfig = getNetworkByName(network);
      if (contractConfig) {
        lines.push(`Contract: ${contractConfig.address}`);
      }

      if (auth.hasWalletKey()) {
        const key = auth.getWalletKey()!;
        lines.push(`Wallet key: ${AuthGuard.maskKey(key)}`);

        try {
          const wallet = new ethers.Wallet(key);
          lines.push(`Address: ${wallet.address}`);

          if (contractConfig?.rpcUrls?.length) {
            try {
              const provider = new ethers.JsonRpcProvider(contractConfig.rpcUrls[0]);
              const balance = await provider.getBalance(wallet.address);
              const balanceEth = ethers.formatEther(balance);
              lines.push(`Balance: ${balanceEth} ETH`);
              if (isLowWalletBalance(balanceEth)) {
                lines.push(formatLowBalanceFundingHint());
              }
            } catch {
              lines.push("Balance: unable to fetch (RPC unavailable)");
            }
          }
        } catch {
          lines.push("Wallet: invalid key format");
        }
      } else {
        lines.push("Wallet key: not configured");
      }

      lines.push("");
      lines.push(`Supported networks: ${getSupportedNetworkNames().join(", ")}`);

      return lines.join("\n");
    }, "wallet_info");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
